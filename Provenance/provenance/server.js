import { createServer } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, normalize, sep } from 'node:path';
import { loadConfig, loadDotEnv, unsafePublicConfig } from './lib/config.js';
import { createHttp } from './lib/http.js';
import { createLlm } from './lib/llm.js';
import { runVerification } from './lib/pipeline.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(ROOT, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

const HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
  'content-security-policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { ...HEADERS, 'content-type': type });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function readBody(req, limit = 4096) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Object.assign(new Error('Request too large'), { status: 413 });
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * Build the request handler. Tests and the demo pass their own `deps` (a stub http client).
 * The server never logs questions and never puts keys or addresses into a reply.
 */
export function createApp({ config, deps, limits = {} } = {}) {
  const maxPerWindow = limits.maxPerWindow ?? 8;
  const windowMs = limits.windowMs ?? 60_000;
  const maxBusy = limits.maxBusy ?? 3;
  const hits = new Map();
  let busy = 0;

  // Behind a host's proxy every request arrives from the proxy's address. Only when the owner says
  // so (TRUST_PROXY=1) is the address the proxy appended read from x-forwarded-for. The LAST entry is
  // the one our own proxy added; earlier entries can be forged by the visitor.
  const clientIp = (req) => {
    if (config?.trustProxy) {
      const parts = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
      if (parts.length) return parts[parts.length - 1];
    }
    return req.socket.remoteAddress || 'unknown';
  };

  const digest = (s) => createHash('sha256').update(String(s)).digest();
  const codeOk = (req) => {
    if (!config?.accessCode) return true;
    const given = req.headers['x-access-code'];
    return typeof given === 'string' && timingSafeEqual(digest(given), digest(config.accessCode));
  };

  const limited = (ip) => {
    const t = Date.now();
    const h = hits.get(ip);
    if (!h || h.reset < t) {
      hits.set(ip, { n: 1, reset: t + windowMs });
      return false;
    }
    h.n++;
    return h.n > maxPerWindow;
  };

  return async function handler(req, res) {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/api/health') {
        return send(res, 200, { ok: true, model: !!config.llm, demo: !!deps.demo, needsCode: !!config.accessCode });
      }
      if (url.pathname === '/api/verify') {
        if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
        // The rate limit runs first, so wrong access codes count against it too.
        if (limited(clientIp(req))) return send(res, 429, { error: 'Too many searches. Wait a minute and try again.' });
        if (!codeOk(req)) return send(res, 401, { error: 'Enter the access code.', needsCode: true });
        if (busy >= maxBusy) return send(res, 503, { error: 'The server is busy. Try again in a moment.' });
        let body;
        try {
          body = JSON.parse(await readBody(req));
        } catch (e) {
          return send(res, e.status || 400, { error: e.status === 413 ? 'Request too large.' : 'Send JSON with a "question".' });
        }
        const mode = ['auto', 'science', 'law'].includes(body?.mode) ? body.mode : 'auto';
        busy++;
        try {
          const report = await Promise.race([
            runVerification({ question: body?.question, mode }, deps),
            new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 90_000)),
          ]);
          if (report.error) return send(res, 400, { error: report.error });
          if (deps.demo) report.demo = true;
          return send(res, 200, report);
        } catch (e) {
          return send(res, 504, { error: e.message === 'timeout' ? 'The search took too long. Try a narrower question.' : 'The search failed unexpectedly.' });
        } finally {
          busy--;
        }
      }
      if (req.method !== 'GET') return send(res, 405, { error: 'Not allowed.' });
      const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
      const file = normalize(join(PUBLIC, rel));
      if (!file.startsWith(PUBLIC + sep)) return send(res, 404, 'Not found', 'text/plain; charset=utf-8');
      const ext = file.slice(file.lastIndexOf('.'));
      if (!TYPES[ext]) return send(res, 404, 'Not found', 'text/plain; charset=utf-8');
      try {
        return send(res, 200, await readFile(file), TYPES[ext]);
      } catch {
        return send(res, 404, 'Not found', 'text/plain; charset=utf-8');
      }
    } catch {
      return send(res, 500, { error: 'Something went wrong.' });
    }
  };
}

function openBrowser(url) {
  const [cmd, args] =
    process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try {
    spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  } catch {
    /* the address is printed anyway */
  }
}

export function start() {
  loadDotEnv(join(ROOT, '.env'));
  const config = loadConfig();
  const http = createHttp({ userAgent: `Provenance/0.1 (non-commercial research tool${config.contactEmail ? `; ${config.contactEmail}` : ''})` });
  const llm = createLlm(config.llm);
  const problem = unsafePublicConfig(config);
  if (problem) {
    console.error(`Not started. ${problem}`);
    process.exit(1);
  }
  if (!['127.0.0.1', 'localhost', '::1'].includes(config.host) && !config.accessCode) {
    console.warn('Warning: this copy is open to anyone who has the address. Set ACCESS_CODE to limit it.');
  }
  const server = createServer(createApp({ config, deps: { http, config, llm } }));
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `Port ${config.port} is already in use. Close the other copy, or set PORT in .env.` : `Could not start: ${e.message}`);
    process.exit(1);
  });
  server.listen(config.port, config.host, () => {
    const url = `http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`;
    console.log(`Provenance is running at ${url}`);
    console.log(config.llm ? 'Model summary: on (checked against the sources)' : 'Model summary: off (sources are listed without a written summary)');
    console.log('Close this window to stop it.');
    if (process.env.OPEN_BROWSER === '1') openBrowser(url);
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) start();
