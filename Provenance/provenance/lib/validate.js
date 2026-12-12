import { normalize, numbersIn } from './text.js';

const MIN_QUOTE = 25;

function recordText(rec) {
  return normalize(`${rec.title} ${rec.abstract}`);
}

/**
 * A model finding survives only if it cites one retrieved, usable record, quotes that record
 * word for word, and uses no number that is missing from the quote or the record.
 * Everything else is dropped, and the reason is kept so the page can show what was rejected.
 */
export function validateFinding(f, recordsById) {
  const text = typeof f?.text === 'string' ? f.text.trim() : '';
  const quote = typeof f?.quote === 'string' ? f.quote.trim() : '';
  const id = typeof f?.record_id === 'string' ? f.record_id : '';
  if (!text || !quote || !id) return { ok: false, why: 'Missing text, quote or record' };
  const rec = recordsById.get(id);
  if (!rec) return { ok: false, why: 'Cited a record that was not retrieved' };
  if (rec.exclusion || rec.integrity?.state === 'retracted') return { ok: false, why: 'Cited a record that cannot support a claim' };
  if (quote.length < MIN_QUOTE) return { ok: false, why: 'Quote too short to check' };
  const hay = recordText(rec);
  if (!hay.includes(normalize(quote))) return { ok: false, why: 'Quote not found in the cited record' };
  const allowed = new Set([...numbersIn(quote), ...numbersIn(rec.title), ...numbersIn(rec.abstract)]);
  const stray = numbersIn(text).find((n) => !allowed.has(n));
  if (stray) return { ok: false, why: `Number ${stray} does not appear in the cited record` };
  return { ok: true, finding: { text, quote, recordId: id } };
}

export function validateModelOutput(out, recordsById) {
  const findings = [];
  const rejected = [];
  const seen = new Set();
  for (const f of Array.isArray(out?.findings) ? out.findings.slice(0, 12) : []) {
    const r = validateFinding(f, recordsById);
    if (!r.ok) {
      rejected.push({ text: String(f?.text ?? '').slice(0, 200), why: r.why });
      continue;
    }
    if (seen.has(r.finding.recordId)) continue; // one finding per record keeps the page readable
    seen.add(r.finding.recordId);
    findings.push(r.finding);
  }

  let answer = null;
  if (findings.length && typeof out?.answer === 'string') {
    const a = out.answer.trim();
    const supportText = findings.map((f) => `${f.text} ${f.quote}`).join(' ');
    const allowed = new Set(numbersIn(supportText));
    if (a && a.length <= 600 && numbersIn(a).every((n) => allowed.has(n))) answer = a;
    else rejected.push({ text: a.slice(0, 200), why: 'Summary used a number or length not backed by the checked findings' });
  }

  const limitations = (Array.isArray(out?.limitations) ? out.limitations : [])
    .filter((x) => typeof x === 'string' && x.trim())
    .slice(0, 4)
    .map((x) => x.trim().slice(0, 300));

  return { answer, findings, rejected, contrary: out?.contrary_found === true, limitations };
}
