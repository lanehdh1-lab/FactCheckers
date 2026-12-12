// Hand-written stand-ins shaped like each API's documented replies.
// Every study here is invented ("widgetol" does not exist). They exist to test the code,
// never to be shown as real results. Real API shapes are checked with: npm run check-apis

import { HttpError } from '../lib/http.js';

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export const ARTICLES = {
  1001: {
    pmid: '1001', title: 'Fixture systematic review of widgetol and outcome risk', journal: 'Journal of Test Fixtures', issn: '1111-1111', year: '2022',
    status: 'MEDLINE', doi: '10.0000/fx.sr', types: ['Journal Article', 'Meta-Analysis', 'Systematic Review'],
    sections: [
      ['BACKGROUND', 'This is an invented review used to test software.'],
      ['RESULTS', 'Across 12 trials with 3,400 participants the pooled risk ratio was 0.85 (95% CI 0.78 to 0.93).'],
      ['CONCLUSIONS', 'The fixture data suggest a small reduction in outcome risk with widgetol.'],
    ],
  },
  1002: {
    pmid: '1002', title: 'Fixture randomized trial of widgetol', journal: 'Journal of Test Fixtures', issn: '1111-1111', year: '2020',
    status: 'MEDLINE', doi: '10.0000/fx.rct', types: ['Journal Article', 'Randomized Controlled Trial'],
    sections: [['', 'In this invented trial (n = 480) outcome events occurred in 8% of the widgetol group and 11% of the control group.']],
  },
  1003: {
    pmid: '1003', title: 'Fixture preprint on widgetol', journal: 'Preprint Server', issn: '', year: '2023',
    status: 'Publisher', doi: '10.0000/fx.preprint', types: ['Journal Article', 'Preprint'],
    sections: [['', 'An invented preprint that has not been peer reviewed.']],
  },
  1004: {
    pmid: '1004', title: 'Widgetol: an editorial', journal: 'Journal of Test Fixtures', issn: '1111-1111', year: '2021',
    status: 'MEDLINE', doi: '10.0000/fx.editorial', types: ['Editorial'], sections: [],
  },
  1005: {
    pmid: '1005', title: 'Fixture trial of widgetol that was later retracted', journal: 'Journal of Test Fixtures', issn: '1111-1111', year: '2019',
    status: 'MEDLINE', doi: '10.0000/fx.retracted', types: ['Journal Article', 'Randomized Controlled Trial', 'Retracted Publication'],
    refs: ['RetractionIn'], sections: [['', 'This invented trial reported a 40% reduction and was retracted.']],
  },
  1006: {
    pmid: '1006', title: 'Fixture cohort note on widgetol', journal: 'Regional Fixture Reports', issn: '2222-2222', year: '2018',
    status: 'PubMed-not-MEDLINE', doi: '10.0000/fx.nonmed', types: ['Journal Article', 'Observational Study'],
    sections: [['', 'An invented observational note from a journal that is not indexed for MEDLINE.']],
  },
  1007: {
    pmid: '1007', title: 'Fixture review of widgetol dosing', journal: 'Journal of Test Fixtures', issn: '1111-1111', year: '2024',
    status: 'MEDLINE', doi: '10.0000/fx.review', types: ['Journal Article', 'Review'],
    sections: [['', 'An invented narrative review of dosing.']],
  },
};

export function pubmedXml(ids) {
  const body = ids
    .map((id) => ARTICLES[id])
    .filter(Boolean)
    .map((a) => {
      const abs = a.sections.length
        ? `<Abstract>${a.sections.map(([l, t]) => `<AbstractText${l ? ` Label="${l}"` : ''}>${esc(t)}</AbstractText>`).join('')}</Abstract>`
        : '';
      const refs = (a.refs || []).length
        ? `<CommentsCorrectionsList>${a.refs.map((r) => `<CommentsCorrections RefType="${r}"><RefSource>x</RefSource></CommentsCorrections>`).join('')}</CommentsCorrectionsList>`
        : '';
      return `<PubmedArticle><MedlineCitation Status="${a.status}" Owner="NLM"><PMID Version="1">${a.pmid}</PMID><Article>
<Journal><ISSN IssnType="Print">${a.issn}</ISSN><JournalIssue><PubDate><Year>${a.year}</Year></PubDate></JournalIssue><Title>${a.journal}</Title></Journal>
<ArticleTitle>${esc(a.title)}</ArticleTitle>${abs}
<PublicationTypeList>${a.types.map((t) => `<PublicationType UI="D000">${t}</PublicationType>`).join('')}</PublicationTypeList></Article>${refs}</MedlineCitation>
<PubmedData><ArticleIdList><ArticleId IdType="pubmed">${a.pmid}</ArticleId><ArticleId IdType="doi">${a.doi}</ArticleId></ArticleIdList></PubmedData></PubmedArticle>`;
    })
    .join('\n');
  return `<?xml version="1.0"?><PubmedArticleSet>${body}</PubmedArticleSet>`;
}

export const epmcJson = {
  hitCount: 3,
  resultList: {
    result: [
      { id: '1001', source: 'MED', pmid: '1001', doi: '10.0000/fx.sr', title: 'Fixture systematic review of widgetol and outcome risk', journalInfo: { journal: { title: 'Journal of Test Fixtures', issn: '1111-1111' }, yearOfPublication: 2022 }, pubYear: '2022', abstractText: 'Across 12 trials with 3,400 participants the pooled risk ratio was 0.85.', pubTypeList: { pubType: ['Journal Article', 'Meta-Analysis'] }, isOpenAccess: 'Y' },
      { id: 'PPR1', source: 'PPR', doi: '10.0000/fx.ppr', title: 'Fixture europe preprint', pubYear: '2023', abstractText: 'Invented.', pubTypeList: { pubType: ['Preprint'] }, isOpenAccess: 'Y' },
      { id: '1007', source: 'MED', pmid: '1007', doi: '10.0000/fx.review', title: 'Fixture review of widgetol dosing', journalInfo: { journal: { title: 'Journal of Test Fixtures' } }, pubYear: '2024', abstractText: 'An invented narrative review of dosing.', pubTypeList: { pubType: ['Journal Article', 'Review'] } },
    ],
  },
};

export function crossrefFor(doi) {
  if (doi === '10.0000/fx.retracted') {
    return { message: { 'updated-by': [{ DOI: '10.0000/fx.retraction-notice', type: 'retraction', source: 'retraction-watch', label: 'Retraction' }] } };
  }
  if (doi === '10.0000/fx.sr') {
    return { message: { 'updated-by': [{ DOI: '10.0000/fx.sr.correction', type: 'correction', source: 'publisher' }] } };
  }
  return { message: {} };
}

export const frJson = {
  results: [
    { title: 'Fixture Widgetol Labeling Requirements', type: 'Rule', document_number: '2099-00001', publication_date: '2099-01-02', effective_on: '2099-07-01', abstract: 'An invented final rule.', html_url: 'https://www.federalregister.gov/d/2099-00001', citation: '99 FR 1', agencies: [{ name: 'Fixture Agency' }], action: 'Final rule.', cfr_references: [{ title: 21, part: 101 }] },
    { title: 'Fixture Widgetol Labeling; Proposed Amendments', type: 'Proposed Rule', document_number: '2099-00002', publication_date: '2099-02-02', effective_on: null, abstract: 'An invented proposal.', html_url: 'https://www.federalregister.gov/d/2099-00002', citation: '99 FR 2', agencies: [{ name: 'Fixture Agency' }], action: 'Notice of proposed rulemaking.', cfr_references: [] },
    { title: 'Fixture Widgetol Interim Measures', type: 'Rule', document_number: '2099-00003', publication_date: '2099-03-02', effective_on: '2099-03-03', abstract: 'An invented interim rule.', html_url: 'https://www.federalregister.gov/d/2099-00003', citation: '99 FR 3', agencies: [], action: 'Interim final rule.', cfr_references: [] },
  ],
};

export const ecfrJson = {
  results: [
    { starts_on: '2099-01-01', ends_on: null, type: 'Section', hierarchy: { title: '21', part: '101', section: '101.9' }, headings: { section: '§ 101.9 Fixture labeling.' }, full_text_excerpt: 'An invented <strong>widgetol</strong> excerpt.', score: 9 },
  ],
};

/** A stand-in for lib/http.js with the same two methods. `overrides` lets a test break one service. */
export function makeStubHttp(overrides = {}) {
  const calls = [];
  const route = async (url) => {
    calls.push(url);
    for (const [needle, handler] of Object.entries(overrides)) {
      if (url.includes(needle)) {
        if (handler instanceof Error) throw handler;
        return typeof handler === 'function' ? handler(url) : handler;
      }
    }
    const u = new URL(url);
    if (u.host === 'eutils.ncbi.nlm.nih.gov') {
      if (u.pathname.endsWith('esearch.fcgi')) {
        const term = u.searchParams.get('term');
        const ids = /systematic/.test(term) ? ['1001'] : /randomized/.test(term) ? ['1002'] : ['1001', '1002', '1003', '1004', '1005', '1006'];
        return { esearchresult: { count: String(ids.length), idlist: ids } };
      }
      return pubmedXml(u.searchParams.get('id').split(','));
    }
    if (u.host === 'www.ebi.ac.uk') return epmcJson;
    if (u.host === 'api.crossref.org') return crossrefFor(decodeURIComponent(u.pathname.replace('/works/', '')));
    if (u.host === 'www.federalregister.gov') return frJson;
    if (u.host === 'www.ecfr.gov') return ecfrJson;
    throw new HttpError('unexpected host in test', 500);
  };
  return {
    calls,
    async getJson(url) {
      const r = await route(url);
      return typeof r === 'string' ? JSON.parse(r) : r;
    },
    async getText(url) {
      const r = await route(url);
      return typeof r === 'string' ? r : JSON.stringify(r);
    },
  };
}
