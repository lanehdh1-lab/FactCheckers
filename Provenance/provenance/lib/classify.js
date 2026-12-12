import { keywords } from './text.js';

const LAW =
  /\b(laws?|statutes?|acts?|u\.?s\.?c\.?|regulations?|regulatory|rules?|rulemaking|cfr|federal register|agency|agencies|fda|epa|sec|osha|ftc|fcc|irs|usda|cdc rule|congress|legal|illegal|compliance|labeling|penalt(?:y|ies)|permitted|prohibited|required to)\b/i;
const SCIENCE =
  /\b(stud(?:y|ies)|trials?|causes?|risks?|effective|efficacy|safe|safety|treat(?:s|ment|ments)?|diseases?|cancer|vaccines?|vaccination|drugs?|health|clinical|evidence|meta-analysis|symptoms?|diet|exercise|supplements?|vitamins?|climate|warming|dose|mortality|infection|disorder|syndrome|therapy|prevent(?:s|ion)?|reduce[sd]?|increase[sd]?|linked|association)\b/i;

/**
 * Decide which kinds of source to search. The person can override with mode.
 * Unclear questions search both and say so, instead of guessing silently.
 */
export function classify(question, mode = 'auto') {
  if (mode === 'science') return { science: true, law: false, reason: 'You chose science.' };
  if (mode === 'law') return { science: false, law: true, reason: 'You chose federal rules.' };
  const law = LAW.test(question);
  const science = SCIENCE.test(question);
  if (law && !science) return { science: false, law: true, reason: 'The question reads as a legal or regulatory one.' };
  if (science && !law) return { science: true, law: false, reason: 'The question reads as a scientific one.' };
  if (law && science) return { science: true, law: true, reason: 'The question mentions both science and regulation.' };
  return { science: true, law: true, reason: 'The question was not clearly scientific or legal, so both were searched.' };
}

export function checkQuestion(raw) {
  const q = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (q.length < 8) return { ok: false, error: 'Write a full question or claim (at least a few words).' };
  if (q.length > 500) return { ok: false, error: 'Keep the question under 500 characters.' };
  if (keywords(q).length < 2) return { ok: false, error: 'Add more detail: name the subject and what you want to know about it.' };
  return { ok: true, question: q };
}
