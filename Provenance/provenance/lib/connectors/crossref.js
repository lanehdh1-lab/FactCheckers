import { HttpError } from '../http.js';

const BASE = 'https://api.crossref.org/works/';

const RETRACTION = /retract/i;
const CONCERN = /concern/i;
const CORRECTION = /(correction|erratum|corrigendum)/i;

/**
 * Crossref lists later notices about a work in "updated-by" (publisher-supplied and Retraction Watch data).
 * Anything we cannot read comes back as checked:false, never as "clear".
 */
export function parseCrossref(data) {
  const msg = data?.message;
  if (!msg || typeof msg !== 'object') return { checked: false, reason: 'Crossref reply had an unexpected shape' };
  const updates = [].concat(msg['updated-by'] ?? []);
  const notes = [];
  let retracted = false;
  let concern = false;
  let corrected = false;
  for (const u of updates) {
    const kind = String(u?.type ?? u?.label ?? '');
    const via = u?.source === 'retraction-watch' ? 'Retraction Watch' : 'publisher';
    if (RETRACTION.test(kind)) {
      retracted = true;
      notes.push(`Retraction recorded by ${via}${u?.DOI ? ` (${u.DOI})` : ''}`);
    } else if (CONCERN.test(kind)) {
      concern = true;
      notes.push(`Expression of concern recorded by ${via}${u?.DOI ? ` (${u.DOI})` : ''}`);
    } else if (CORRECTION.test(kind)) {
      corrected = true;
      notes.push(`Correction recorded by ${via}`);
    }
  }
  return { checked: true, retracted, concern, corrected, notes };
}

export async function checkDoi(http, doi, { contactEmail = '' } = {}) {
  if (!doi) return { checked: false, reason: 'No DOI to look up' };
  const mail = contactEmail ? `?mailto=${encodeURIComponent(contactEmail)}` : '';
  try {
    return parseCrossref(await http.getJson(`${BASE}${encodeURI(doi)}${mail}`));
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return { checked: false, reason: 'DOI not found in Crossref' };
    return { checked: false, reason: e?.message || 'Crossref lookup failed' };
  }
}
