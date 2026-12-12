import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePubmedXml } from '../lib/connectors/pubmed.js';
import { parseEuropePmc } from '../lib/connectors/europepmc.js';
import { parseCrossref } from '../lib/connectors/crossref.js';
import { parseFederalRegister, frLabel } from '../lib/connectors/federalregister.js';
import { parseEcfr } from '../lib/connectors/ecfr.js';
import { evidenceType, exclusionReason, dedupe } from '../lib/filter.js';
import { classify, checkQuestion } from '../lib/classify.js';
import { keywords, numbersIn, normalize } from '../lib/text.js';
import { redact } from '../lib/http.js';
import { pubmedXml, epmcJson, crossrefFor, frJson, ecfrJson } from '../testdata/fixtures.js';

test('PubMed XML: abstract sections, types, status, DOI and retraction flags', () => {
  const [sr, , , , retracted] = parsePubmedXml(pubmedXml(['1001', '1002', '1003', '1004', '1005']));
  assert.equal(sr.pmid, '1001');
  assert.equal(sr.medlineStatus, 'MEDLINE');
  assert.equal(sr.doi, '10.0000/fx.sr');
  assert.equal(sr.year, '2022');
  assert.match(sr.abstract, /^BACKGROUND: .*RESULTS: Across 12 trials.*CONCLUSIONS: /);
  assert.equal(sr.abstractSections.length, 3);
  assert.ok(sr.pubTypes.includes('Meta-Analysis'));
  assert.equal(retracted.flags.retracted, true);
});

test('PubMed XML: markup inside titles is stripped and entities decoded', () => {
  const xml = pubmedXml(['1001']).replace('Fixture systematic review', 'Fixture <i>systematic</i> &amp; review');
  assert.equal(parsePubmedXml(xml)[0].title.startsWith('Fixture systematic & review'), true);
});

test('Europe PMC reply is parsed, and preprints keep their source marker', () => {
  const recs = parseEuropePmc(epmcJson);
  assert.equal(recs.length, 3);
  assert.equal(recs[1].sourceDb, 'PPR');
  assert.equal(recs[0].id, 'pmid:1001');
  assert.throws(() => parseEuropePmc({}), /unexpected shape/);
});

test('Crossref: retraction and correction notices, and unreadable replies are never "clear"', () => {
  const r = parseCrossref(crossrefFor('10.0000/fx.retracted'));
  assert.equal(r.retracted, true);
  assert.match(r.notes[0], /Retraction Watch/);
  assert.equal(parseCrossref(crossrefFor('10.0000/fx.sr')).corrected, true);
  assert.equal(parseCrossref({ message: {} }).retracted, false);
  assert.equal(parseCrossref({}).checked, false);
});

test('Federal Register: labels keep final, interim and proposed rules apart', () => {
  const docs = parseFederalRegister(frJson);
  assert.deepEqual(docs.map((d) => d.docType), ['Final rule', 'Proposed rule', 'Interim final rule']);
  assert.equal(docs[0].cfrRefs[0], '21 CFR 101');
  assert.equal(docs[1].inForce, 'no');
  assert.equal(frLabel({ type: 'Notice' }), 'Notice');
  assert.equal(parseFederalRegister({ results: [{ ...frJson.results[0], html_url: 'javascript:alert(1)' }] })[0].url, '');
});

test('eCFR: citations, links and history flag', () => {
  const [s] = parseEcfr(ecfrJson);
  assert.equal(s.citation, '21 CFR § 101.9');
  assert.equal(s.url, 'https://www.ecfr.gov/current/title-21/section-101.9');
  assert.equal(s.abstract, 'An invented widgetol excerpt.');
  assert.equal(s.inForce, 'current-compilation');
  const old = parseEcfr({ results: [{ ...ecfrJson.results[0], ends_on: '2020-01-01' }] })[0];
  assert.equal(old.inForce, 'not-current');
});

test('study design comes from publication-type labels', () => {
  assert.equal(evidenceType({ pubTypes: ['Meta-Analysis'] }).level, 1);
  assert.equal(evidenceType({ pubTypes: ['Randomized Controlled Trial'] }).level, 2);
  assert.equal(evidenceType({ pubTypes: ['Clinical Trial, Phase II'] }).level, 3);
  assert.equal(evidenceType({ pubTypes: ['Case Reports'] }).level, 5);
  assert.match(evidenceType({ pubTypes: ['Journal Article'] }).label, /design not labeled/);
});

test('exclusions: preprints, editorials, letters, notices', () => {
  assert.match(exclusionReason({ pubTypes: ['Preprint'], title: 'x' }), /Preprint/);
  assert.match(exclusionReason({ pubTypes: [], sourceDb: 'PPR', title: 'x' }), /Preprint/);
  assert.match(exclusionReason({ pubTypes: ['Letter'], title: 'x' }), /Letter|letter/);
  assert.match(exclusionReason({ pubTypes: ['Journal Article'], title: 'Retraction: some paper' }), /notice/);
  assert.equal(exclusionReason({ pubTypes: ['Journal Article'], title: 'A normal study' }), null);
});

test('dedupe merges by DOI or PMID and never loses a retraction flag', () => {
  const a = { id: 'pmid:1', pmid: '1', doi: '', sourceNames: ['PubMed'], pubTypes: [], flags: { retracted: false }, abstract: '' };
  const b = { id: 'doi:x', pmid: '', doi: 'x', sourceNames: ['Europe PMC'], pubTypes: ['Review'], flags: { retracted: true }, abstract: 'text' };
  const c = { id: 'pmid:1', pmid: '1', doi: 'x', sourceNames: ['Europe PMC'], pubTypes: [], flags: {}, abstract: '' };
  const out = dedupe([a, b, c]);
  assert.equal(out.length, 1);
  assert.equal(out[0].flags.retracted, true);
  assert.equal(out[0].doi, 'x');
  assert.equal(out[0].abstract, 'text');
});

test('question routing and checks', () => {
  assert.deepEqual(pick(classify('Does vitamin D reduce fracture risk in adults?')), { science: true, law: false });
  assert.deepEqual(pick(classify('What does the FDA regulation on food labeling require?')), { science: false, law: true });
  assert.deepEqual(pick(classify('Tell me about widgets and gadgets')), { science: true, law: true });
  assert.deepEqual(pick(classify('anything here', 'law')), { science: false, law: true });
  assert.equal(checkQuestion('   ').ok, false);
  assert.equal(checkQuestion('Does vitamin D reduce fracture risk?').ok, true);
});
const pick = ({ science, law }) => ({ science, law });

test('text helpers', () => {
  assert.deepEqual(keywords('Does vitamin D supplementation reduce the risk of fractures?'), ['vitamin', 'supplementation', 'reduce', 'risk', 'fractures']);
  assert.deepEqual(numbersIn('n = 1,200 and 0.85 (95% CI)'), ['1200', '0.85', '95']);
  assert.equal(normalize('  Hello’s   WORLD '), "hello's world");
  assert.ok(!redact('https://x/?api_key=abc123&term=a').includes('abc123'));
});
