// Scoring for scanner trials (diagnostics page and iPad sweep). Pure functions, unit tested.

/** Expected answer for a card under a test "holding" mode, or null when correctness isn't scored. */
export function expectedAnswerFn(mode) {
  if (mode === 'pattern') return (n) => 'ABCD'[(n - 1) % 4];
  if (/^[ABCD]$/.test(mode)) return () => mode;
  return null;
}

/**
 * Summary of one sweep: how fast the class was captured and how accurately.
 * @param {object} p
 * @param {number} p.expected cards in the room (numbered 1..expected)
 * @param {Map<number,{answer:string,t:number}>} p.firstAccepted first accepted answer per card; t = ms since the sweep started
 * @param {Map<number,string>} p.final last accepted answer per card
 * @param {string} p.mode holding mode ('any', 'pattern', 'A'..'D')
 */
export function sweepSummary({ expected, firstAccepted, final, mode }) {
  // Only cards 1..expected count toward progress; anything else is reported as `extra`.
  const inRange = [...firstAccepted].filter(([card]) => card >= 1 && card <= expected);
  const extra = [...firstAccepted.keys()].filter((card) => card < 1 || card > expected).sort((a, b) => a - b);
  const times = inRange.map(([, x]) => x.t).sort((a, b) => a - b);
  const timeTo = (pct) => {
    const need = Math.ceil((pct / 100) * expected);
    return need <= times.length ? times[need - 1] : null;
  };
  const expect = expectedAnswerFn(mode);
  const wrong = [];
  let judged = 0;
  if (expect) {
    for (const [card, answer] of final) {
      judged++;
      if (answer !== expect(card)) wrong.push(card);
    }
  }
  const missing = [];
  for (let n = 1; n <= expected; n++) if (!firstAccepted.has(n)) missing.push(n);
  return {
    captured: inRange.length,
    capturedPct: (inRange.length / expected) * 100,
    t50: timeTo(50),
    t90: timeTo(90),
    t95: timeTo(95),
    t100: timeTo(100),
    judged,
    correctPct: judged ? ((judged - wrong.length) / judged) * 100 : null,
    wrong: wrong.sort((a, b) => a - b),
    missing,
    extra,
  };
}
