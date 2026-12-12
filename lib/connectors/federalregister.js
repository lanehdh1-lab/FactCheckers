import { stripTags } from '../text.js';

const BASE = 'https://www.federalregister.gov/api/v1/documents.json';
const FIELDS = [
  'title',
  'type',
  'document_number',
  'publication_date',
  'effective_on',
  'abstract',
  'html_url',
  'citation',
  'agencies',
  'action',
  'cfr_references',
];

/** Plain-language label that keeps rules, proposals and notices apart. */
export function frLabel(doc) {
  const text = `${doc.title || ''} ${doc.action || ''}`;
  if (doc.type === 'Rule') {
    if (/interim final/i.test(text)) return 'Interim final rule';
    if (/direct final/i.test(text)) return 'Direct final rule';
    return 'Final rule';
  }
  if (doc.type === 'Proposed Rule') return 'Proposed rule';
  if (doc.type === 'Presidential Document') return 'Presidential document';
  if (doc.type === 'Notice') return 'Notice';
  return doc.type || 'Federal Register document';
}

export function parseFederalRegister(data) {
  const list = data?.results;
  if (!Array.isArray(list)) throw new Error('Federal Register reply had an unexpected shape');
  return list.map((d) => {
    const label = frLabel(d);
    return {
      id: `fr:${d.document_number}`,
      kind: 'law',
      sourceNames: ['Federal Register'],
      docType: label,
      inForce: label === 'Final rule' || label === 'Interim final rule' || label === 'Direct final rule' ? 'check-ecfr' : 'no',
      title: stripTags(d.title || ''),
      citation: d.citation || '',
      docNumber: d.document_number,
      agencies: (d.agencies || []).map((a) => a?.name).filter(Boolean),
      action: stripTags(d.action || ''),
      cfrRefs: (d.cfr_references || []).map((c) => `${c.title} CFR ${c.part}`).filter((s) => !s.includes('undefined')),
      publicationDate: d.publication_date || '',
      effectiveOn: d.effective_on || '',
      abstract: stripTags(d.abstract || ''),
      url: typeof d.html_url === 'string' && d.html_url.startsWith('https://') ? d.html_url : '',
    };
  });
}

export async function searchFederalRegister(http, term, { max = 10, types = [] } = {}) {
  const params = new URLSearchParams();
  params.set('conditions[term]', term);
  params.set('per_page', String(max));
  params.set('order', 'relevance');
  for (const t of types) params.append('conditions[type][]', t);
  for (const f of FIELDS) params.append('fields[]', f);
  return parseFederalRegister(await http.getJson(`${BASE}?${params}`));
}
