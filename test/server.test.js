import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApp } from '../server.js';
import { unsafePublicConfig, loadConfig } from '../lib/config.js';
import { makeStubHttp } from '../testdata/fixtures.js';

const config = { llm: { apiKey: 'sk-SECRET-key' } };

async function withServer(limits, fn, cfg = config) {
  const server = createServer(createApp({ config: cfg, deps: { http: makeStubHttp(), config: cfg, llm: null }, limits }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base);
  } finally {
    await new Promise((r) => server.close(r));
  }
}

const post = (base, body, headers = {}) =>
  fetch(`${base}/api/verify`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

test('a valid question returns a report and no secrets', async () => {
  await withServer({}, async (base) => {
    const res = await post(base, { question: 'Does widgetol reduce outcome risk?', mode: 'science' });
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.ok(!text.includes('SECRET'));
    assert.ok(JSON.parse(text).science.records.length > 0);
  });
});

test('bad input gets a 400 with a plain message', async () => {
  await withServer({}, async (base) => {
    assert.equal((await post(base, '{not json')).status, 400);
    const short = await post(base, { question: 'hi' });
    assert.equal(short.status, 400);
    assert.match((await short.json()).error, /full question/);
  });
});

test('oversized requests are refused', async () => {
  await withServer({}, async (base) => {
    assert.equal((await post(base, { question: 'x'.repeat(9000) })).status, 413);
  });
});

test('searches are rate limited per address', async () => {
  await withServer({ maxPerWindow: 2 }, async (base) => {
    const q = { question: 'Does widgetol reduce outcome risk?', mode: 'science' };
    assert.equal((await post(base, q)).status, 200);
    assert.equal((await post(base, q)).status, 200);
    assert.equal((await post(base, q)).status, 429);
  });
});

test('files outside the public folder cannot be read', async () => {
  await withServer({}, async (base) => {
    for (const p of ['/../server.js', '/..%2fserver.js', '/%2e%2e/package.json', '/.env', '/lib/config.js']) {
      const res = await fetch(base + p);
      assert.equal(res.status, 404, p);
    }
  });
});

test('security headers are set and the page is served', async () => {
  await withServer({}, async (base) => {
    const res = await fetch(base + '/');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-security-policy'), /default-src 'none'/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  });
});

const Q = { question: 'Does widgetol reduce outcome risk?', mode: 'science' };
const guarded = { llm: null, accessCode: 'a-long-test-phrase' };

test('with an access code set, searches need the right code', async () => {
  await withServer({}, async (base) => {
    const none = await post(base, Q);
    assert.equal(none.status, 401);
    assert.equal((await none.json()).needsCode, true);
    assert.equal((await post(base, Q, { 'x-access-code': 'wrong-wrong-wrong' })).status, 401);
    assert.equal((await post(base, Q, { 'x-access-code': 'a-long-test-phrase' })).status, 200);
  }, guarded);
});

test('wrong access codes count against the rate limit', async () => {
  await withServer({ maxPerWindow: 3 }, async (base) => {
    for (let i = 0; i < 3; i++) assert.equal((await post(base, Q, { 'x-access-code': `guess-${i}` })).status, 401);
    assert.equal((await post(base, Q, { 'x-access-code': 'a-long-test-phrase' })).status, 429);
  }, guarded);
});

test('health says whether a code is needed and never reveals it', async () => {
  await withServer({}, async (base) => {
    const text = await (await fetch(base + '/api/health')).text();
    assert.equal(JSON.parse(text).needsCode, true);
    assert.ok(!text.includes('a-long-test-phrase'));
  }, guarded);
  await withServer({}, async (base) => {
    assert.equal((await (await fetch(base + '/api/health')).json()).needsCode, false);
  });
});

test('behind a proxy each visitor is limited separately, but only when the proxy is trusted', async () => {
  const via = (ip) => ({ 'x-forwarded-for': `203.0.113.250, ${ip}` });
  await withServer({ maxPerWindow: 1 }, async (base) => {
    assert.equal((await post(base, Q, via('198.51.100.1'))).status, 200);
    assert.equal((await post(base, Q, via('198.51.100.2'))).status, 200);
    assert.equal((await post(base, Q, via('198.51.100.1'))).status, 429);
  }, { llm: null, trustProxy: true });
  // Not trusted: a visitor cannot dodge the limit by inventing header values.
  await withServer({ maxPerWindow: 1 }, async (base) => {
    assert.equal((await post(base, Q, via('198.51.100.1'))).status, 200);
    assert.equal((await post(base, Q, via('198.51.100.2'))).status, 429);
  }, { llm: null });
});

test('app files are served with the right types', async () => {
  await withServer({}, async (base) => {
    const m = await fetch(base + '/manifest.webmanifest');
    assert.equal(m.status, 200);
    assert.match(m.headers.get('content-type'), /manifest\+json/);
    const manifest = await m.json();
    const sizes = manifest.icons.map((i) => i.sizes);
    assert.ok(sizes.includes('192x192') && sizes.includes('512x512'));
    assert.equal(manifest.display, 'standalone');
    for (const i of manifest.icons) {
      const png = await fetch(base + i.src);
      assert.equal(png.status, 200, i.src);
      assert.equal(png.headers.get('content-type'), 'image/png');
    }
    const sw = await fetch(base + '/sw.js');
    assert.equal(sw.status, 200);
    assert.match(sw.headers.get('content-type'), /javascript/);
    assert.match(await sw.text(), /startsWith\('\/api\/'\)/);
    assert.match((await fetch(base + '/')).headers.get('content-security-policy'), /worker-src 'self'/);
  });
});

test('a public address with a model key and no access code is refused', () => {
  const llm = { apiKey: 'k', model: 'm', baseUrl: 'https://x' };
  assert.match(unsafePublicConfig({ host: '0.0.0.0', llm, accessCode: '' }), /ACCESS_CODE/);
  assert.match(unsafePublicConfig({ host: '0.0.0.0', llm: null, accessCode: 'short' }), /at least 12/);
  assert.equal(unsafePublicConfig({ host: '0.0.0.0', llm, accessCode: 'twelve-chars-ok' }), null);
  assert.equal(unsafePublicConfig({ host: '127.0.0.1', llm, accessCode: '' }), null);
  assert.equal(unsafePublicConfig({ host: '0.0.0.0', llm: null, accessCode: '' }), null);
});

test('config reads the new settings', () => {
  const c = loadConfig({ ACCESS_CODE: 'abc', TRUST_PROXY: '1', HOST: '0.0.0.0' });
  assert.equal(c.accessCode, 'abc');
  assert.equal(c.trustProxy, true);
  assert.equal(loadConfig({}).trustProxy, false);
});
