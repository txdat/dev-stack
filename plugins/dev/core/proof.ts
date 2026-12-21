// The order of a branch's proof commits, shared by the plan gate (gate-check.ts) and a direct
// edit's dev-check.js sequence (../rules/plan-verification.md). It imports nothing.

/** A revised plan's or a direct edit's test change: neither proof nor implementation. */
export const UPDATE_SUBJECT = /^test\(update\):/;

/**
 * Whether subjects, oldest first, prove test-first: at least one proof commit (subjects matching
 * re), nothing before the first proof, and an implementation commit after the last proof. Proof
 * commits may follow each other, such as one per TC. A test(update) commit counts as neither.
 * Returns "none" without a proof commit and "order" when the proof is out of sequence.
 */
export const proofOrder = (subjects: readonly string[], re: RegExp): "ok" | "none" | "order" => {
  let proofs = 0;
  let waiting = false;
  let seen = false;
  let bad = false;
  for (const s of subjects) {
    if (UPDATE_SUBJECT.test(s)) continue;
    if (re.test(s)) {
      proofs++;
      waiting = true;
      seen = true;
      continue;
    }
    if (!seen) bad = true;
    waiting = false;
  }
  return proofs < 1 ? "none" : waiting || bad ? "order" : "ok";
};
