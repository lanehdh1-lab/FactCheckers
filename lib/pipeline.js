import { keywords, stripTags } from './text.js';
import { classify, checkQuestion } from './classify.js';
import { searchPubmed, fetchPubmedByIds } from './connectors/pubmed.js';
import { searchEuropePmc } from './connectors/europepmc.js';
import { checkDoi } from './connectors/crossref.js';
import { searchFederalRegister } from './connectors/federalregister.js';
import { searchEcfr } from './connectors/ecfr.js';
import { annotate, dedupe, excerpt, integrity, rank } from './filter.js';
import { validateModelOutput } from './validate.js';
import { evidenceAvailable, modelConfidence } from './confidence.js';

const SHOW_SCIENCE = 12;
const NOT_VERIFIED = 'Not verified from authorized sources.';

const safeMsg = (e) => stripTags(String(e?.message || 'Request failed')).slice(0, 200);

export function searchLinks(q) {
  const enc = encodeURIComponent(q);
  return [
    { name: 'PubMed', url: `https://pubmed.ncbi.nlm.nih.gov/?term=${enc}`, note: 'Run the same search yourself' },
    { name: 'Google Scholar', url: `https://scholar.google.com/scholar?q=${enc}`, note: 'Finding aid, not evidence' },
    { name: 'Cornell Legal Information Institute', url: `https://www.law.cornell.edu/search/site/${enc}`, note: 'United States Code and other law' },
    { name: 'GovInfo', url: 'https://www.govinfo.gov/', note: 'Official statutes and the Code of Federal Regulations' },
    { name: 'Cochrane Library', url: 'https://www.cochranelibrary.com/', note: 'Systematic reviews of health care' },
    { name: 'Consensus', url: 'https://consensus.app/', note: 'Finding aid, not evidence' },
  ];
}

function makeTracker(trail) {
  return async function track(source, label, query, fn) {
    const t = Date.now();
    try {
      const recs = await fn();
      trail.searches.push({ source, label, query, ok: true, count: recs.length, ms: Date.now() - t });
      return recs;
    } catch (e) {
      trail.searches.push({ source, label, query, ok: false, count: 0, ms: Date.now() - t, error: safeMsg(e) });
      return [];
    }
  };
}

async function runScience(q, deps, trail) {
  const { http, config } = deps;
  const track = makeTracker(trail);
  const kw = keywords(q, 6);
  const terms = kw.join(' ');
  const pm = (term, max = 15) => () => searchPubmed(http, term, { max, cfg: config });

  const [primary, reviews, trials, epmc] = await Promise.all([
    track('PubMed', 'Primary search', terms, pm(terms)),
    track('PubMed', 'Systematic reviews and meta-analyses', `(${terms}) AND (systematic[sb] OR meta-analysis[pt])`, pm(`(${terms}) AND (systematic[sb] OR meta-analysis[pt])`, 10)),
    track('PubMed', 'Randomized trials', `(${terms}) AND randomized controlled trial[pt]`, pm(`(${terms}) AND randomized controlled trial[pt]`, 10)),
    track('Europe PMC', 'Primary search (preprints excluded)', terms, () => searchEuropePmc(http, terms, { max: 15 })),
  ]);

  let extra = [];
  if (!primary.length && kw.length > 3) {
    const short = kw.slice(0, 3).join(' ');
    trail.notices.push(`The six-word search found nothing in PubMed, so a shorter search was tried: "${short}".`);
    extra = await track('PubMed', 'Shorter search', short, pm(short));
  }

  let merged = dedupe([...primary, ...extra, ...reviews, ...trials, ...epmc]);

  const needStatus = merged.filter((r) => r.pmid && !r.medlineStatus).map((r) => r.pmid).slice(0, 20);
  if (needStatus.length) {
    const fetched = await track('PubMed', 'Peer-review status lookup', needStatus.join(','), () => fetchPubmedByIds(http, needStatus, config));
    merged = dedupe([...merged, ...fetched]);
  }

  const annotated = merged.map(annotate);
  const excluded = annotated
    .filter((r) => r.exclusion)
    .map((r) => ({ id: r.id, title: r.title, reason: r.exclusion, source: r.sourceNames.join(', '), url: r.url }));
  const usable = annotated.filter((r) => !r.exclusion).sort(rank);
  const shown = usable.slice(0, SHOW_SCIENCE);

  // Retraction check for every record that will be shown.
  trail.integrity.attempted = shown.length;
  await Promise.all(
    shown.map(async (r) => {
      const cr = r.doi ? await checkDoi(http, r.doi, config) : { checked: false, reason: 'No DOI to look up' };
      if (cr.checked) trail.integrity.completed++;
      else trail.integrity.failed++;
      r.integrity = integrity(r, cr);
    }),
  );

  const kept = [];
  for (const r of shown) {
    if (r.integrity.state === 'retracted') {
      excluded.push({ id: r.id, title: r.title, reason: `Retracted. ${r.integrity.notes.join('; ')}`, source: r.sourceNames.join(', '), url: r.url });
    } else {
      r.excerpt = excerpt(r);
      kept.push(r);
    }
  }
  return { records: kept, pool: annotated, excluded, notShown: Math.max(0, usable.length - shown.length), terms };
}

async function runLaw(q, deps, trail) {
  const { http } = deps;
  const track = makeTracker(trail);
  const kw = keywords(q, 6);
  const terms = kw.join(' ');
  const run = async (t) =>
    Promise.all([
      track('eCFR', 'Section search', t, () => searchEcfr(http, t, { max: 8 })),
      track('Federal Register', 'Rules and proposed rules', t, () => searchFederalRegister(http, t, { max: 8, types: ['RULE', 'PRORULE'] })),
      track('Federal Register', 'All document types', t, () => searchFederalRegister(http, t, { max: 6 })),
    ]);
  let [ecfr, rules, all] = await run(terms);
  if (!ecfr.length && !rules.length && !all.length && kw.length > 3) {
    const short = kw.slice(0, 3).join(' ');
    trail.notices.push(`The six-word search found nothing, so a shorter search was tried: "${short}".`);
    [ecfr, rules, all] = await run(short);
  }
  const seen = new Set();
  const records = [];
  for (const r of [...ecfr, ...rules, ...all]) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    records.push(r);
  }
  const order = (r) => (r.sourceNames[0] === 'eCFR' ? 0 : r.docType === 'Final rule' || r.docType === 'Interim final rule' || r.docType === 'Direct final rule' ? 1 : r.docType === 'Proposed rule' ? 2 : 3);
  records.sort((a, b) => order(a) - order(b));
  return { records: records.slice(0, 14) };
}

function scienceAnswer(usable) {
  const ev = evidenceAvailable(usable);
  if (!usable.length) return { text: NOT_VERIFIED, ev };
  const reviews = usable.filter((r) => r.level === 1).length;
  const supported = usable.filter((r) => r.peerReview.status === 'supported').length;
  const text =
    `Found ${usable.length} journal record${usable.length === 1 ? '' : 's'} that can be used as evidence ` +
    `(${supported} with a supported peer-review status, ${reviews} systematic review${reviews === 1 ? '' : 's'} or meta-analys${reviews === 1 ? 'is' : 'es'}). ` +
    'This list shows what exists; it does not by itself decide whether the claim is true.';
  return { text, ev };
}

function lawAnswer(records) {
  if (!records.length) return NOT_VERIFIED;
  const count = (t) => records.filter((r) => r.docType === t).length;
  const sections = records.filter((r) => r.sourceNames[0] === 'eCFR').length;
  const parts = [];
  if (sections) parts.push(`${sections} Code of Federal Regulations section${sections === 1 ? '' : 's'}`);
  const finals = count('Final rule') + count('Interim final rule') + count('Direct final rule');
  if (finals) parts.push(`${finals} published rule${finals === 1 ? '' : 's'}`);
  if (count('Proposed rule')) parts.push(`${count('Proposed rule')} proposed rule${count('Proposed rule') === 1 ? '' : 's'} (not law in force)`);
  const other = records.length - sections - finals - count('Proposed rule');
  if (other > 0) parts.push(`${other} other Federal Register document${other === 1 ? '' : 's'}`);
  return `Found ${parts.join(', ')}. Open each official record to read the exact text.`;
}

export async function runVerification({ question, mode = 'auto' }, deps) {
  const { llm } = deps;
  const startedAt = Date.now();
  const check = checkQuestion(question);
  if (!check.ok) return { error: check.error };
  const q = check.question;
  const route = classify(q, mode);
  const trail = { searches: [], integrity: { attempted: 0, completed: 0, failed: 0 }, notices: [route.reason], model: { used: false, reason: 'No model is configured, so no summary was written.' } };

  const [sci, law] = await Promise.all([route.science ? runScience(q, deps, trail) : null, route.law ? runLaw(q, deps, trail) : null]);

  const records = sci ? sci.records : [];
  // Every retrieved record is known to the checker, so a citation of a retracted or excluded one is
  // rejected for the right reason instead of looking like an invented id.
  const byId = new Map((sci ? sci.pool : []).map((r) => [r.id, r]));

  let answerText;
  let rating = null;
  let basis = 'rules';
  let findings = [];
  let rejected = [];
  let limitations = [];

  const sAns = sci ? scienceAnswer(records) : null;
  const lAns = law ? lawAnswer(law.records) : null;
  answerText = [sAns?.text, lAns].filter(Boolean).join(' ');
  if ((!sAns || sAns.text === NOT_VERIFIED) && (!lAns || lAns === NOT_VERIFIED)) answerText = NOT_VERIFIED;
  if (sci) rating = { label: 'Evidence available', ...sAns.ev };

  if (sci && records.length && llm) {
    const forModel = records.filter((r) => r.abstract).slice(0, 8);
    let feedback = '';
    const model = { used: true, attempts: 0, accepted: 0, rejected: 0 };
    for (let attempt = 0; attempt < 2; attempt++) {
      model.attempts++;
      try {
        const out = await llm.summarize({ question: q, records: forModel, feedback });
        const v = validateModelOutput(out, byId);
        model.rejected = v.rejected.length;
        if (v.findings.length) {
          findings = v.findings;
          rejected = v.rejected;
          limitations = v.limitations;
          model.accepted = v.findings.length;
          if (v.answer) answerText = [v.answer, lAns].filter(Boolean).join(' ');
          rating = { label: 'Confidence', ...modelConfidence(v.findings, byId, v.contrary) };
          basis = 'model';
          break;
        }
        feedback = v.rejected.map((x) => x.why).slice(0, 4).join('; ') || 'No usable findings';
        rejected = v.rejected;
      } catch (e) {
        model.error = safeMsg(e);
        break;
      }
    }
    if (basis !== 'model' && !model.error) {
      rating = { label: 'Confidence', value: 'Not verified', why: 'The model summary failed checking against the retrieved records, so none of it is shown.' };
    }
    trail.model = model;
  }

  const questionLinks = searchLinks(q);
  const assessment = [];
  if (sci) {
    assessment.push('Only abstracts and record metadata were read, not full texts.');
    assessment.push('Peer-review status describes the journal, not the individual article. Retraction checks use PubMed and Crossref data.');
    assessment.push('Contrary evidence is looked for only through the searches listed below. A study missing here may still exist.');
    if (trail.integrity.failed) assessment.push(`${trail.integrity.failed} of ${trail.integrity.attempted} retraction checks could not be completed; those records are marked as not fully checked.`);
  }
  if (law) {
    assessment.push('eCFR is a continuously updated compilation, not the official legal edition. Confirm exact wording at GovInfo.');
    assessment.push('Statutes passed by Congress (U.S. Code) and state law are not searched in this version. Use the links below.');
    if (law.records.some((r) => r.docType === 'Proposed rule')) assessment.push('Proposed rules are agency proposals, not law in force.');
  }
  assessment.push(...limitations.map((l) => `Model note: ${l}`));

  const failed = trail.searches.filter((s) => !s.ok);
  return {
    question: q,
    generatedAt: new Date().toISOString(),
    route: { science: route.science, law: route.law },
    answer: { text: answerText, basis, rating },
    science: sci ? { records, excluded: sci.excluded, notShown: sci.notShown } : null,
    law: law ? { records: law.records } : null,
    findings: findings.map((f) => ({ ...f })),
    rejectedFindings: rejected,
    assessment,
    links: questionLinks,
    trail: { ...trail, failedSearches: failed.length, tookMs: Date.now() - startedAt },
  };
}
