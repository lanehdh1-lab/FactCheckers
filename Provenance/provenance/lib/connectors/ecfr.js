import { stripTags } from '../text.js';

const BASE = 'https://www.ecfr.gov/api/search/v1/results';

export function parseEcfr(data) {
  const list = data?.results;
  if (!Array.isArray(list)) throw new Error('eCFR reply had an unexpected shape');
  const out = [];
  for (const r of list) {
    const h = r.hierarchy || {};
    const title = h.title;
    if (!title) continue;
    const heads = r.headings || {};
    const hh = r.hierarchy_headings || {};
    const heading = stripTags(heads.section || heads.part || heads.subpart || heads.chapter || hh.section || hh.part || '');
    let citation;
    let url;
    if (h.section) {
      citation = `${title} CFR § ${h.section}`;
      url = `https://www.ecfr.gov/current/title-${title}/section-${h.section}`;
    } else if (h.part) {
      citation = `${title} CFR Part ${h.part}`;
      url = `https://www.ecfr.gov/current/title-${title}/part-${h.part}`;
    } else {
      citation = `Title ${title} CFR`;
      url = `https://www.ecfr.gov/current/title-${title}`;
    }
    const current = !r.ends_on;
    out.push({
      id: `ecfr:${citation}`,
      kind: 'law',
      sourceNames: ['eCFR'],
      docType: 'Code of Federal Regulations',
      inForce: current ? 'current-compilation' : 'not-current',
      title: heading || citation,
      citation,
      agencies: [],
      cfrRefs: [citation],
      publicationDate: '',
      effectiveOn: r.starts_on || '',
      abstract: stripTags(r.full_text_excerpt || ''),
      url,
    });
  }
  return out;
}

export async function searchEcfr(http, term, { max = 10 } = {}) {
  const params = new URLSearchParams({ query: term, per_page: String(max), page: '1' });
  return parseEcfr(await http.getJson(`${BASE}?${params}`));
}
