import { readFileSync } from 'node:fs';

/** Minimal .env reader so the project needs no packages. Existing environment values win. */
export function loadDotEnv(path = '.env', env = process.env) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return;
  }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let value = m[2];
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    if (env[m[1]] === undefined) env[m[1]] = value;
  }
}

export function loadConfig(env = process.env) {
  const llm =
    env.LLM_BASE_URL && env.LLM_API_KEY && env.LLM_MODEL
      ? { baseUrl: env.LLM_BASE_URL.replace(/\/+$/, ''), apiKey: env.LLM_API_KEY, model: env.LLM_MODEL }
      : null;
  return {
    port: Number(env.PORT) || 3000,
    host: env.HOST || '127.0.0.1',
    contactEmail: env.CONTACT_EMAIL || '',
    ncbiApiKey: env.NCBI_API_KEY || '',
    accessCode: env.ACCESS_CODE || '',
    trustProxy: env.TRUST_PROXY === '1',
    llm,
  };
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);

/**
 * Returns a plain-language problem when the settings would let strangers on the internet use
 * the owner's model account, or null when the settings are fine to run.
 */
export function unsafePublicConfig(config) {
  if (LOOPBACK.has(config.host)) return null;
  if (config.llm && !config.accessCode) {
    return 'This copy is reachable from other computers and has a model key, but no ACCESS_CODE. Anyone who finds the address could spend your model credit. Set ACCESS_CODE to a long phrase (12 or more characters), or remove the model settings.';
  }
  if (config.accessCode && config.accessCode.length < 12) {
    return 'ACCESS_CODE is too short for a public address. Use at least 12 characters.';
  }
  return null;
}
