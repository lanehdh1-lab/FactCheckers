import { truncate } from './text.js';

const NOT_RESEARCH = new Set([
  'editorial',
  'letter',
  'comment',
  'news',
  'newspaper article',
  'interview',
  'biography',
  'congress',
  'published erratum',
  'retraction of publication',
  'expression of concern',
  'introductory journal article',
  'personal narrative',
  'lecture',
  'webcast',
  'legal case',
]);
const NOTICE_TITLE = /^(retraction|retracted|erratum|correction|corrigendum|expression of concern)\b/i;

const has = (types, ...names) => names.some((n) => types.includes(n));

/** Study design from the journal's own publication-type labels. Level 1 is the strongest design. */
export function evidenceType(rec) {
  const t = (rec.pubTypes || []).map((x) => x.toLowerCase());
  if (has(t, 'meta-analysis', 'systematic review')) return { label: 'Systematic review / meta-analysis', level: 1 };
  if (has(t, 'randomized controlled trial')) return { label: 'Randomized trial', level: 2 };
  if (t.some((x) => x.startsWith('clinical trial') || x === 'controlled clinical trial'))
    return { label: 'Clinical trial', level: 3 };
  if (has(t, 'observational study')) return { label: 'Observational study', level: 3 };
  if (has(t, 'case reports')) return { label: 'Case report', level: 5 };
  if (has(t, 'practice guideline', 'guideline')) return { label: 'Guideline', level: 4 };
  if (has(t, 'review', 'review-article')) return { label: 'Narrative review', level: 4 };
  return { label: 'Journal article (design not labeled)', level: 4 };
}

/** Why a science record cannot be used as support, or null if it can. */
export function exclusionReason(rec) {
  const t = (rec.pubTypes || []).map((x) => x.toLowerCase());
  if (rec.sourceDb === 'PPR' || t.includes('preprint')) return 'Preprint (not peer reviewed)';
  const bad = t.find((x) => NOT_RESEARCH.has(x));
  if (bad) return `Not a research article (${bad})`;
  if (NOTICE_TITLE.test(rec.title || '')) return 'Correction or retraction notice';
  if (!rec.title) return 'No title in the record';
  return null;
}

/**
 * Peer-review status. We can only vouch for the journal, never for one article's review.
 * "supported": PubMed marks the record as indexed for MEDLINE, which means NLM selected the journal
 * after a scientific quality review that looks at how explicit its peer-review process is.
 */
export function peerReview(rec) {
  if (rec.medlineStatus === 'MEDLINE') {
    return {
      status: 'supported',
      basis: 'Journal is indexed for MEDLINE (NLM reviews each journal, including how explicit its peer review is). This does not confirm the review of this single article.',
    };
  }
  if (rec.medlineStatus) {
    return { status: 'unconfirmed', basis: `PubMed status "${rec.medlineStatus}": not indexed for MEDLINE, so no journal-level peer-review check is on record.` };
  }
  return { status: 'unconfirmed', basis: 'No PubMed record was found for this article, so no peer-review indicator is available.' };
}

/** Retraction and concern state from every check that actually ran. */
export function integrity(rec, crossref) {
  const notes = [];
  let retracted = !!rec.flags?.retracted;
  let concern = !!rec.flags?.concern;
  if (rec.flags?.retracted) notes.push('PubMed marks this record as retracted');
  if (rec.flags?.concern) notes.push('PubMed lists an expression of concern');
  if (rec.flags?.erratum) notes.push('PubMed lists an erratum');
  const checked = !!crossref?.checked;
  if (checked) {
    retracted ||= !!crossref.retracted;
    concern ||= !!crossref.concern;
    notes.push(...(crossref.notes || []));
  } else if (crossref?.reason) {
    notes.push(`Crossref not checked: ${crossref.reason}`);
  }
  let state = 'unchecked';
  if (retracted) state = 'retracted';
  else if (concern) state = 'concern';
  else if (checked) state = 'clear';
  return { state, notes };
}

const SAMPLE = /\b(n\s*=\s*[\d,]+|[\d,]{2,}\s+(?:participants|patients|subjects|adults|children|women|men|individuals|people|studies|trials))\b/i;

/** What the abstract itself says, in its own words. Nothing here is written by a model. */
export function excerpt(rec) {
  const sections = rec.abstractSections || [];
  const concl = sections.find((s) => /^(conclusions?|interpretation|findings)$/i.test(s.label));
  const takeaway = concl ? truncate(concl.text, 320) : '';
  const sample = (rec.abstract.match(SAMPLE) || [])[0] || '';
  return {
    text: rec.abstract ? truncate(rec.abstract, 520) : '',
    takeaway,
    sample: sample.trim(),
  };
}

export function annotate(rec) {
  const type = evidenceType(rec);
  return {
    ...rec,
    evidenceLabel: type.label,
    level: type.level,
    exclusion: exclusionReason(rec),
    peerReview: peerReview(rec),
    access: rec.abstract ? 'Abstract' : 'Citation only',
  };
}

function absorb(target, r) {
  for (const n of r.sourceNames) if (!target.sourceNames.includes(n)) target.sourceNames.push(n);
  for (const f of ['doi', 'pmid', 'pmcid', 'journal', 'issn', 'year', 'abstract', 'medlineStatus', 'title']) {
    if (!target[f] && r[f]) target[f] = r[f];
  }
  if (!target.abstractSections?.length && r.abstractSections?.length) target.abstractSections = r.abstractSections;
  for (const t of r.pubTypes || []) if (!target.pubTypes.includes(t)) target.pubTypes.push(t);
  for (const k of ['retracted', 'concern', 'erratum']) target.flags[k] ||= !!r.flags?.[k];
  if (r.sourceDb === 'PPR') target.sourceDb = 'PPR';
  if (r.openAccess) target.openAccess = true;
  if (target.pmid) target.id = `pmid:${target.pmid}`;
}

/**
 * Records that share a DOI or PMID are one study. Fields missing on the first copy are filled from later
 * ones, flags are combined, and a record that links two earlier entries merges them into one.
 */
export function dedupe(records) {
  const byKey = new Map();
  let out = [];
  const keysOf = (r) => [r.doi && `doi:${r.doi}`, r.pmid && `pmid:${r.pmid}`, r.id].filter(Boolean);
  for (const r of records) {
    const matches = [...new Set(keysOf(r).map((k) => byKey.get(k)).filter(Boolean))];
    let target;
    if (!matches.length) {
      target = { ...r, sourceNames: [...r.sourceNames], pubTypes: [...(r.pubTypes || [])], flags: { ...r.flags } };
      out.push(target);
    } else {
      target = matches[0];
      for (const other of matches.slice(1)) {
        absorb(target, other);
        out = out.filter((x) => x !== other);
      }
      absorb(target, r);
      for (const [k, v] of byKey) if (matches.includes(v)) byKey.set(k, target);
    }
    for (const k of keysOf(target)) byKey.set(k, target);
  }
  return out;
}

export function rank(a, b) {
  const sup = (x) => (x.peerReview.status === 'supported' ? 0 : 1);
  return sup(a) - sup(b) || a.level - b.level || Number(b.year || 0) - Number(a.year || 0);
}
