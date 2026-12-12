import { stripTags } from '../text.js';

const BASE = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search';

export function parseEuropePmc(data) {
  const list = data?.resultList?.result;
  if (!Array.isArray(list)) throw new Error('Europe PMC reply had an unexpected shape');
  return list.map((r) => {
    const pubTypes = [].concat(r?.pubTypeList?.pubType ?? []).map(String);
    const journal = r?.journalInfo?.journal ?? {};
    return {
      id: r.pmid ? `pmid:${r.pmid}` : r.doi ? `doi:${String(r.doi).toLowerCase()}` : `epmc:${r.source}:${r.id}`,
      kind: 'science',
      sourceNames: ['Europe PMC'],
      sourceDb: r.source || '',
      pmid: r.pmid || '',
      pmcid: r.pmcid || '',
      doi: String(r.doi || '').toLowerCase(),
      title: stripTags(r.title || ''),
      journal: stripTags(journal.title || r.journalTitle || ''),
      issn: journal.issn || '',
      year: String(r.pubYear || r?.journalInfo?.yearOfPublication || ''),
      abstract: stripTags(r.abstractText || ''),
      abstractSections: [],
      pubTypes,
      medlineStatus: '',
      flags: { retracted: pubTypes.includes('Retracted Publication'), concern: false, erratum: false },
      openAccess: r.isOpenAccess === 'Y',
      url: r.pmid
        ? `https://europepmc.org/article/MED/${r.pmid}`
        : r.pmcid
          ? `https://europepmc.org/article/PMC/${String(r.pmcid).replace(/^PMC/, '')}`
          : `https://europepmc.org/article/${r.source}/${r.id}`,
    };
  });
}

/** Europe PMC also indexes preprints (source PPR). They are removed in the query and again in the filter. */
export async function searchEuropePmc(http, terms, { max = 15 } = {}) {
  const params = new URLSearchParams({
    query: `(${terms}) AND NOT SRC:PPR`,
    format: 'json',
    resultType: 'core',
    pageSize: String(max),
  });
  return parseEuropePmc(await http.getJson(`${BASE}?${params}`));
}
