/**
 * Confidence from the records behind the checked findings, never from the model's own opinion.
 * This version reads abstracts only, so it never says High: that needs full-text review.
 */
export function modelConfidence(findings, recordsById, contrary = false) {
  if (!findings.length) {
    return { value: 'Not verified', why: 'No model finding passed checking against the retrieved records.' };
  }
  const cited = findings.map((f) => recordsById.get(f.recordId)).filter(Boolean);
  const supported = cited.filter((r) => r.peerReview.status === 'supported' && r.integrity.state !== 'concern');
  const strongDesign = supported.some((r) => r.level <= 2);

  let value = 'Low';
  let why = 'The checked findings rest on records without a supported peer-review status or a strong design.';
  if (supported.length >= 2 && strongDesign) {
    value = 'Moderate';
    why = `${supported.length} checked findings come from journals with a supported peer-review status, including a systematic review or randomized trial. Only abstracts were read, so this is the highest rating the tool gives.`;
  } else if (supported.length >= 1 && strongDesign) {
    value = 'Moderate';
    why = 'One checked finding comes from a supported journal and a strong design. Only abstracts were read.';
  } else if (supported.length >= 1) {
    why = 'Checked findings come from supported journals, but none is a systematic review or randomized trial.';
  }
  if (contrary && value === 'Moderate') {
    value = 'Low';
    why = 'The model reported contrary or mixed findings among the records, which lowers the rating.';
  }
  return { value, why };
}

/** Without a model nothing says whether the claim is true, so only the evidence on hand is described. */
export function evidenceAvailable(usable) {
  if (!usable.length) return { value: 'Not verified from authorized sources', why: 'No usable journal record was found.' };
  const supported = usable.filter((r) => r.peerReview.status === 'supported');
  const strong = supported.filter((r) => r.level <= 2);
  if (strong.length) return { value: 'Strong designs found', why: `${strong.length} systematic review(s), meta-analysis or randomized trial in supported journals.` };
  if (supported.length) return { value: 'Some evidence found', why: `${supported.length} record(s) in supported journals, none a systematic review or randomized trial.` };
  return { value: 'Weak evidence found', why: 'No record has a supported peer-review status.' };
}
