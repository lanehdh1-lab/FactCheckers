const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MAX_BYTES = 8 * 1024 * 1024;

export class HttpError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

/** Never let a key travel into an error message or log line. */
export function redact(url) {
  return String(url).replace(/(api_key|apikey|key|token)=[^&]+/gi, '$1=[redacted]');
}

/**
 * Small HTTP client: timeout, retry on 429/5xx/network errors, a gap between calls to the
 * same host (the free APIs ask for politeness), and a short cache of successful answers.
 * Connectors only use getJson/getText, so tests can swap in a stub with the same two methods.
 */
export function createHttp(opts = {}) {
  const {
    fetchImpl = globalThis.fetch,
    timeoutMs = 15000,
    retries = 2,
    minGapMs = 350,
    ttlMs = 10 * 60 * 1000,
    userAgent = 'Provenance/0.1 (non-commercial research tool)',
    now = () => Date.now(),
  } = opts;

  const cache = new Map();
  const chains = new Map();
  const lastAt = new Map();

  function pace(host) {
    if (!minGapMs) return Promise.resolve();
    const prev = chains.get(host) || Promise.resolve();
    const next = prev.then(async () => {
      const wait = (lastAt.get(host) || 0) + minGapMs - now();
      if (wait > 0) await sleep(wait);
      lastAt.set(host, now());
    });
    chains.set(host, next.catch(() => {}));
    return next;
  }

  async function request(url, accept) {
    const hit = cache.get(url);
    if (hit && hit.expires > now()) return hit.body;

    const host = new URL(url).host;
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt++) {
      await pace(host);
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), timeoutMs);
      try {
        const res = await fetchImpl(url, {
          signal: ctl.signal,
          headers: { accept, 'user-agent': userAgent },
        });
        if (res.status === 429 || res.status >= 500) {
          lastError = new HttpError(`${host} answered HTTP ${res.status}`, res.status);
        } else if (!res.ok) {
          throw new HttpError(`${host} answered HTTP ${res.status}`, res.status);
        } else {
          const body = await res.text();
          if (body.length > MAX_BYTES) throw new HttpError(`${host} sent too much data`, 413);
          cache.set(url, { body, expires: now() + ttlMs });
          return body;
        }
      } catch (e) {
        if (e instanceof HttpError && e.status < 429) throw e;
        lastError =
          e instanceof HttpError
            ? e
            : new HttpError(e?.name === 'AbortError' ? `${host} timed out` : `${host} could not be reached`, 0);
      } finally {
        clearTimeout(timer);
      }
      if (attempt < retries) await sleep(400 * 2 ** attempt);
    }
    throw lastError;
  }

  return {
    async getText(url) {
      return request(url, 'text/xml, text/plain, */*');
    },
    async getJson(url) {
      const body = await request(url, 'application/json');
      try {
        return JSON.parse(body);
      } catch {
        throw new HttpError(`${new URL(url).host} sent a reply that was not JSON`, 502);
      }
    },
  };
}
