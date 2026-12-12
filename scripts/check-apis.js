// Calls each real service once and checks the reply has the fields this program reads.
// Run it first on your own computer: npm run check-apis
import { loadConfig, loadDotEnv } from '../lib/config.js';
import { createHttp } from '../lib/http.js';
import { searchPubmed } from '../lib/connectors/pubmed.js';
import { searchEuropePmc } from '../lib/connectors/europepmc.js';
import { checkDoi } from '../lib/connectors/crossref.js';
import { searchFederalRegister } from '../lib/connectors/federalregister.js';
import { searchEcfr } from '../lib/connectors/ecfr.js';

loadDotEnv();
const config = loadConfig();
const http = createHttp({ minGapMs: 400 });
let failed = 0;

async function check(name, fn) {
  try {
    const out = await fn();
    console.log(`PASS  ${name}${out ? `  (${out})` : ''}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}  ${e.message}`);
  }
}
const need = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

await check('PubMed search + record fetch', async () => {
  const r = await searchPubmed(http, 'aspirin colorectal cancer', { max: 3, cfg: config });
  need(r.length > 0, 'no records');
  need(r.every((x) => x.pmid && x.title), 'record without pmid or title');
  need(r.some((x) => x.medlineStatus), 'no MEDLINE status found in any record');
  need(r.some((x) => x.pubTypes.length), 'no publication types found');
  return `${r.length} records, first: ${r[0].title.slice(0, 50)}`;
});

await check('Europe PMC search', async () => {
  const r = await searchEuropePmc(http, 'aspirin colorectal cancer', { max: 3 });
  need(r.length > 0, 'no records');
  need(r.every((x) => x.title), 'record without title');
  need(!r.some((x) => x.sourceDb === 'PPR'), 'a preprint came back');
  return `${r.length} records`;
});

await check('Crossref DOI lookup (ordinary paper)', async () => {
  const r = await checkDoi(http, '10.1056/NEJMoa2034577', config);
  need(r.checked, r.reason || 'not checked');
  return `retracted=${r.retracted}`;
});

await check('Crossref retraction detection (a well-known retracted paper)', async () => {
  const r = await checkDoi(http, '10.1016/S0140-6736(97)11096-0', config);
  need(r.checked, r.reason || 'not checked');
  need(r.retracted, 'known retraction was NOT detected: the retraction check cannot be trusted until this passes');
  return r.notes[0];
});

await check('Federal Register search', async () => {
  const r = await searchFederalRegister(http, 'infant formula', { max: 3 });
  need(r.length > 0, 'no documents');
  need(r.every((x) => x.docType && x.title), 'document without type or title');
  need(r.some((x) => x.url), 'no document link');
  return r.map((x) => x.docType).join(', ');
});

await check('eCFR search', async () => {
  const r = await searchEcfr(http, 'infant formula', { max: 3 });
  need(r.length > 0, 'no sections');
  need(r.every((x) => x.citation && x.url), 'section without citation or link');
  return r[0].citation;
});

console.log(failed ? `\n${failed} check(s) failed. Send the FAIL lines to be fixed.` : '\nAll checks passed.');
process.exit(failed ? 1 : 0);
