import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expectedAnswerFn, sweepSummary } from '../src/scan/trial-stats.js';

test('holding modes give the expected answer per card', () => {
  const p = expectedAnswerFn('pattern');
  assert.deepEqual([1, 2, 3, 4, 5, 8, 30].map(p), ['A', 'B', 'C', 'D', 'A', 'D', 'B']);
  assert.equal(expectedAnswerFn('C')(17), 'C');
  assert.equal(expectedAnswerFn('any'), null);
});

const first = (pairs) => new Map(pairs.map(([card, answer, t]) => [card, { answer, t }]));

test('time-to-percent uses the nth fastest capture', () => {
  // 10 cards expected; 9 captured at 1..9 s
  const fa = first(Array.from({ length: 9 }, (_, i) => [i + 1, 'ABCD'[i % 4], (i + 1) * 1000]));
  const s = sweepSummary({ expected: 10, firstAccepted: fa, final: new Map(), mode: 'any' });
  assert.equal(s.captured, 9);
  assert.equal(s.capturedPct, 90);
  assert.equal(s.t50, 5000);
  assert.equal(s.t90, 9000);
  assert.equal(s.t95, null, '95% of 10 needs all 10');
  assert.equal(s.t100, null);
  assert.deepEqual(s.missing, [10]);
  assert.equal(s.correctPct, null);
});

test('correctness is judged on the final answer', () => {
  const fa = first([[1, 'A', 100], [2, 'B', 200], [3, 'D', 300], [4, 'D', 400]]);
  const final = new Map([[1, 'A'], [2, 'B'], [3, 'C'], [4, 'A']]); // card 3 corrected itself, card 4 changed to wrong
  const s = sweepSummary({ expected: 4, firstAccepted: fa, final, mode: 'pattern' });
  assert.equal(s.t100, 400);
  assert.equal(s.judged, 4);
  assert.deepEqual(s.wrong, [4]);
  assert.equal(s.correctPct, 75);
});

test('card numbers outside 1..expected are reported as extra, not progress', () => {
  const fa = first([[1, 'A', 100], [35, 'B', 200]]);
  const s = sweepSummary({ expected: 2, firstAccepted: fa, final: new Map(), mode: 'any' });
  assert.equal(s.captured, 1);
  assert.equal(s.capturedPct, 50);
  assert.equal(s.t50, 100);
  assert.equal(s.t100, null);
  assert.deepEqual(s.missing, [2]);
  assert.deepEqual(s.extra, [35]);
});
