import test from 'node:test';
import assert from 'node:assert/strict';
import { runVerification } from '../lib/pipeline.js';
import { HttpError } from '../lib/http.js';
import { makeStubHttp, pubmedXml } from '../testdata/fixtures.js';

const config = { contactEmail: '', ncbiApiKey: 'ncbi-SECRET-key', llm: { baseUrl: 'x', apiKey: 'sk-SECRET-key', model: 'm' } };
const Q = 'Does widgetol reduce outcome risk?';
const deps = (overrides, llm = null) => ({ http: makeStubHttp(overrides), config, llm });
const ids = (recs) => recs.map((r) => r.id);

test('science search keeps real journal records and removes the rest with reasons', async () => {
  const r = await runVerification({ question: Q, mode: 'science' }, deps());
  const usable = ids(r.science.records);
  assert.ok(usable.includes('pmid:1001') && usable.includes('pmid:1002'));
  assert.ok(!usable.includes('pmid:1003'), 'PubMed-labeled preprint removed');
  assert.ok(!usable.includes('pmid:1004'), 'editorial removed');
  assert.ok(!usable.includes('pmid:1005'), 'retracted study removed');
  const reasons = Object.fromEntries(r.science.excluded.map((e) => [e.id, e.reason]));
  assert.match(reasons['pmid:1003'], /Preprint/);
  assert.match(reasons['pmid:1004'], /Not a research article/);
  assert.match(reasons['pmid:1005'], /Retracted/);
});

test('Europe PMC preprints never appear as evidence', async () => {
  const r = await runVerification({ question: Q, mode: 'science' }, deps());
  assert.ok(!r.science.records.some((x) => /preprint/i.test(x.title)));
});

test('records found twice are merged and carry both source names', async () => {
  const r = await runVerification({ question: Q, mode: 'science' }, deps());
  const sr = r.science.records.find((x) => x.id === 'pmid:1001');
  assert.deepEqual(sr.sourceNames.sort(), ['Europe PMC', 'PubMed']);
  assert.equal(r.science.records.filter((x) => x.doi === '10.0000/fx.sr').length, 1);
});

test('peer-review status: MEDLINE journals supported, others unconfirmed, never overstated', async () => {
  const r = await runVerification({ question: Q, mode: 'science' }, deps());
  const by = Object.fromEntries(r.science.records.map((x) => [x.id, x]));
  assert.equal(by['pmid:1001'].peerReview.status, 'supported');
  assert.equal(by['pmid:1006'].peerReview.status, 'unconfirmed');
  assert.match(by['pmid:1001'].peerReview.basis, /does not confirm the review of this single article/);
  assert.equal(by['pmid:1007'].peerReview.status, 'supported', 'Europe PMC-only record gets a PubMed status lookup');
});

test('systematic review ranks before trial before note', async () => {
  const r = await runVerification({ question: Q, mode: 'science' }, deps());
  const order = ids(r.science.records);
  assert.ok(order.indexOf('pmid:1001') < order.indexOf('pmid:1002'));
  assert.ok(order.indexOf('pmid:1002') < order.indexOf('pmid:1006'));
});

test('a correction notice is shown as a note, not hidden', async () => {
  const r = await runVerification({ question: Q, mode: 'science' }, deps());
  const sr = r.science.records.find((x) => x.id === 'pmid:1001');
  assert.equal(sr.integrity.state, 'clear');
  assert.ok(sr.integrity.notes.some((n) => /Correction/.test(n)));
});

test('empty search returns Not verified', async () => {
  const r = await runVerification({ question: Q, mode: 'science' }, deps({
    'esearch.fcgi': { esearchresult: { count: '0', idlist: [] } },
    'europepmc': { resultList: { result: [] } },
  }));
  assert.equal(r.answer.text, 'Not verified from authorized sources.');
  assert.equal(r.answer.rating.value, 'Not verified from authorized sources');
  assert.equal(r.science.records.length, 0);
});

test('a service outage is reported and the rest still works', async () => {
  const r = await runVerification({ question: Q, mode: 'science' }, deps({ europepmc: new HttpError('www.ebi.ac.uk answered HTTP 503', 503) }));
  const epmc = r.trail.searches.find((s) => s.source === 'Europe PMC');
  assert.equal(epmc.ok, false);
  assert.match(epmc.error, /503/);
  assert.ok(r.science.records.length > 0);
  assert.equal(r.trail.failedSearches, 1);
});

test('retraction lookup failure marks records not fully checked instead of clear', async () => {
  const r = await runVerification({ question: Q, mode: 'science' }, deps({ 'api.crossref.org': new HttpError('api.crossref.org answered HTTP 503', 503) }));
  assert.ok(r.science.records.length > 0);
  assert.ok(r.science.records.every((x) => x.integrity.state === 'unchecked'));
  assert.ok(r.assessment.some((a) => /could not be completed/.test(a)));
});

test('retracted study is caught by Crossref even when PubMed did not flag it', async () => {
  // Strip every retraction flag from the PubMed reply, so only Crossref can reveal it.
  const flagless = (url) =>
    pubmedXml(new URL(url).searchParams.get('id').split(','))
      .replace(/<PublicationType UI="D000">Retracted Publication<\/PublicationType>/g, '')
      .replace(/RetractionIn/g, 'Other');
  const r = await runVerification({ question: Q, mode: 'science' }, deps({ 'efetch.fcgi': flagless }));
  const hit = r.science.excluded.find((e) => e.id === 'pmid:1005');
  assert.ok(hit, 'retracted study is excluded');
  assert.match(hit.reason, /Retraction recorded by Retraction Watch/);
  assert.ok(!r.science.records.some((x) => x.id === 'pmid:1005'));
});

// ---- model step -------------------------------------------------------------------

const goodFinding = {
  record_id: 'pmid:1001',
  text: 'A review of 12 trials found a pooled risk ratio of 0.85.',
  quote: 'Across 12 trials with 3,400 participants the pooled risk ratio was 0.85',
};

test('model findings are checked: invented ids, retracted records, wrong quotes and stray numbers are rejected', async () => {
  const llm = {
    async summarize() {
      return {
        answer: 'The retrieved review reports a pooled risk ratio of 0.85.',
        contrary_found: false,
        limitations: ['Invented data.'],
        findings: [
          goodFinding,
          { record_id: 'pmid:9999', text: 'Invented study.', quote: 'This quote belongs to a record that does not exist at all' },
          { record_id: 'pmid:1005', text: 'Retracted study found a 40% reduction.', quote: 'This invented trial reported a 40% reduction and was retracted.' },
          { record_id: 'pmid:1002', text: 'Trial found events in 8% of widgetol.', quote: 'a sentence the abstract never contains anywhere inside it' },
          { record_id: 'pmid:1002', text: 'Trial found events in 99% of widgetol.', quote: 'outcome events occurred in 8% of the widgetol group and 11% of the control group' },
        ],
      };
    },
  };
  const r = await runVerification({ question: Q, mode: 'science' }, deps({}, llm));
  assert.equal(r.findings.length, 1);
  assert.equal(r.findings[0].recordId, 'pmid:1001');
  const why = r.rejectedFindings.map((x) => x.why).join(' | ');
  assert.match(why, /not retrieved/);
  assert.match(why, /cannot support/);
  assert.match(why, /Quote not found/);
  assert.match(why, /Number 99 does not appear/);
  assert.equal(r.answer.basis, 'model');
  assert.equal(r.answer.rating.label, 'Confidence');
  assert.equal(r.answer.rating.value, 'Moderate');
  assert.notEqual(r.answer.rating.value, 'High', 'abstract-only evidence never rates High');
});

test('a model answer with a number that no checked finding supports is replaced', async () => {
  const llm = { async summarize() { return { answer: 'It cuts risk by 77%.', findings: [goodFinding] }; } };
  const r = await runVerification({ question: Q, mode: 'science' }, deps({}, llm));
  assert.ok(!r.answer.text.includes('77'));
  assert.match(r.answer.text, /Found \d+ journal record/);
});

test('if every model finding fails checking, the model text is not shown and confidence is Not verified', async () => {
  const llm = { async summarize() { return { answer: 'Definitely works.', findings: [{ record_id: 'pmid:9999', text: 'x', quote: 'nothing here matches any retrieved record at all' }] }; } };
  const r = await runVerification({ question: Q, mode: 'science' }, deps({}, llm));
  assert.equal(r.findings.length, 0);
  assert.equal(r.answer.rating.value, 'Not verified');
  assert.ok(!r.answer.text.includes('Definitely'));
  assert.equal(r.trail.model.attempts, 2, 'one retry');
});

test('a model outage falls back to the plain evidence list', async () => {
  const llm = { async summarize() { throw new Error('The model could not be reached'); } };
  const r = await runVerification({ question: Q, mode: 'science' }, deps({}, llm));
  assert.equal(r.answer.basis, 'rules');
  assert.equal(r.trail.model.error, 'The model could not be reached');
  assert.ok(r.science.records.length > 0);
});

test('contrary findings lower the rating', async () => {
  const llm = { async summarize() { return { answer: 'Results are mixed.', contrary_found: true, findings: [goodFinding, { record_id: 'pmid:1002', text: 'A trial found events in 8% of the group.', quote: 'outcome events occurred in 8% of the widgetol group and 11% of the control group' }] }; } };
  const r = await runVerification({ question: Q, mode: 'science' }, deps({}, llm));
  assert.equal(r.answer.rating.value, 'Low');
});

// ---- law -------------------------------------------------------------------------------

test('proposed rules are labeled and are never presented as law in force', async () => {
  const r = await runVerification({ question: 'What does the FDA rule on widgetol labeling require?', mode: 'law' }, deps());
  const by = Object.fromEntries(r.law.records.map((x) => [x.id, x]));
  assert.equal(by['fr:2099-00002'].docType, 'Proposed rule');
  assert.equal(by['fr:2099-00002'].inForce, 'no');
  assert.equal(by['fr:2099-00001'].docType, 'Final rule');
  assert.equal(by['fr:2099-00003'].docType, 'Interim final rule');
  assert.ok(by['ecfr:21 CFR § 101.9']);
  assert.equal(by['ecfr:21 CFR § 101.9'].url, 'https://www.ecfr.gov/current/title-21/section-101.9');
  assert.match(r.answer.text, /\(not law in force\)/);
  assert.ok(r.assessment.some((a) => /Proposed rules are agency proposals/.test(a)));
  assert.ok(r.assessment.some((a) => /not the official legal edition/.test(a)));
  assert.ok(r.assessment.some((a) => /Statutes passed by Congress/.test(a)));
  assert.equal(r.law.records[0].sourceNames[0], 'eCFR', 'current regulation text comes first');
});

test('secrets never reach the reply', async () => {
  const llm = { async summarize() { return { answer: 'ok', findings: [goodFinding] }; } };
  const r = await runVerification({ question: Q, mode: 'auto' }, deps({}, llm));
  const text = JSON.stringify(r);
  assert.ok(!text.includes('SECRET'));
  assert.ok(!text.includes('sk-'));
});

test('bad questions are refused with a plain message', async () => {
  for (const q of ['', 'hi', 'x'.repeat(501), 'the of and to in on at']) {
    const r = await runVerification({ question: q }, deps());
    assert.ok(r.error, `expected an error for ${q.slice(0, 10)}`);
  }
});
