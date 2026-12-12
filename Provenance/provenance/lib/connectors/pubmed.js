import { decodeEntities, stripTags } from '../text.js';

const BASE = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/';

function auth(cfg = {}) {
  const p = { tool: 'provenance' };
  if (cfg.contactEmail) p.email = cfg.contactEmail;
  if (cfg.ncbiApiKey) p.api_key = cfg.ncbiApiKey;
  return p;
}

const first = (s, re) => {
  const m = s.match(re);
  return m ? m[1] : '';
};

/** Parse PubMed efetch XML into plain records. Exported so tests can feed it fixtures. */
export function parsePubmedXml(xml) {
  const records = [];
  for (const chunk of String(xml).split(/<PubmedArticle[ >]/).slice(1)) {
    const body = chunk.split('</PubmedArticle>')[0];
    const pmid = first(body, /<PMID[^>]*>(\d+)<\/PMID>/);
    if (!pmid) continue;

    const abstractBlock = first(body, /<Abstract>([\s\S]*?)<\/Abstract>/);
    const sections = [...abstractBlock.matchAll(/<AbstractText([^>]*)>([\s\S]*?)<\/AbstractText>/g)].map((m) => ({
      label: stripTags(first(m[1], /Label="([^"]*)"/)),
      text: stripTags(m[2]),
    }));
    const abstract = sections.map((s) => (s.label ? `${s.label}: ${s.text}` : s.text)).join(' ').trim();

    const refTypes = [...body.matchAll(/<CommentsCorrections[^>]*RefType="(\w+)"/g)].map((m) => m[1]);
    const pubTypes = [...body.matchAll(/<PublicationType[^>]*>([^<]+)<\/PublicationType>/g)].map((m) =>
      decodeEntities(m[1]).trim(),
    );
    const year =
      first(body, /<PubDate>[\s\S]*?<Year>(\d{4})<\/Year>/) ||
      first(body, /<PubDate>[\s\S]*?<MedlineDate>[^<]*?(\d{4})/) ||
      first(body, /<ArticleDate[^>]*>[\s\S]*?<Year>(\d{4})<\/Year>/);

    records.push({
      pmid,
      title: stripTags(first(body, /<ArticleTitle[^>]*>([\s\S]*?)<\/ArticleTitle>/)),
      journal: stripTags(first(body, /<Journal>[\s\S]*?<Title>([\s\S]*?)<\/Title>/)),
      issn: stripTags(first(body, /<ISSN[^>]*>([^<]+)<\/ISSN>/)),
      year,
      abstract,
      abstractSections: sections,
      pubTypes,
      medlineStatus: first(body, /<MedlineCitation[^>]*\sStatus="([^"]+)"/),
      doi: stripTags(
        first(body, /<ArticleId IdType="doi">([^<]+)<\/ArticleId>/) ||
          first(body, /<ELocationID[^>]*EIdType="doi"[^>]*>([^<]+)<\/ELocationID>/),
      ).toLowerCase(),
      pmcid: stripTags(first(body, /<ArticleId IdType="pmc">([^<]+)<\/ArticleId>/)),
      flags: {
        retracted: refTypes.includes('RetractionIn') || pubTypes.includes('Retracted Publication'),
        concern: refTypes.includes('ExpressionOfConcernIn'),
        erratum: refTypes.includes('ErratumIn'),
      },
    });
  }
  return records;
}

function toRecord(r) {
  return {
    id: `pmid:${r.pmid}`,
    kind: 'science',
    sourceNames: ['PubMed'],
    pmid: r.pmid,
    doi: r.doi || '',
    pmcid: r.pmcid || '',
    title: r.title,
    journal: r.journal,
    issn: r.issn,
    year: r.year,
    abstract: r.abstract,
    abstractSections: r.abstractSections,
    pubTypes: r.pubTypes,
    medlineStatus: r.medlineStatus || '',
    flags: r.flags,
    url: `https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/`,
  };
}

export async function fetchPubmedByIds(http, ids, cfg) {
  if (!ids.length) return [];
  const params = new URLSearchParams({ db: 'pubmed', id: ids.join(','), retmode: 'xml', ...auth(cfg) });
  const xml = await http.getText(`${BASE}efetch.fcgi?${params}`);
  return parsePubmedXml(xml).map(toRecord);
}

/** Search PubMed, then fetch the full records for the hits. */
export async function searchPubmed(http, term, { max = 15, cfg } = {}) {
  const params = new URLSearchParams({
    db: 'pubmed',
    term,
    retmax: String(max),
    retmode: 'json',
    sort: 'relevance',
    ...auth(cfg),
  });
  const data = await http.getJson(`${BASE}esearch.fcgi?${params}`);
  const ids = data?.esearchresult?.idlist;
  if (!Array.isArray(ids)) throw new Error('PubMed search reply had an unexpected shape');
  return fetchPubmedByIds(http, ids, cfg);
}
