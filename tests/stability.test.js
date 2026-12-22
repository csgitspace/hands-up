import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StabilityTracker } from '../src/scan/stability.js';

test('an answer is accepted after two consecutive matching reads', () => {
  const t = new StabilityTracker({ minReads: 2, minMs: 0 });
  assert.equal(t.observe(7, 'B', 0), null);
  assert.deepEqual(t.observe(7, 'B', 100), { card: 7, answer: 'B', previous: null, t: 100 });
  assert.equal(t.observe(7, 'B', 200), null, 'no repeat event while unchanged');
});

test('minMs holds acceptance until the streak is long enough', () => {
  const t = new StabilityTracker({ minReads: 2, minMs: 250 });
  t.observe(1, 'A', 0);
  assert.equal(t.observe(1, 'A', 100), null);
  assert.equal(t.observe(1, 'A', 200), null);
  assert.equal(t.observe(1, 'A', 300).answer, 'A');
});

test('a mid-rotation flicker does not change the answer', () => {
  const t = new StabilityTracker({ minReads: 2, minMs: 0 });
  t.observe(3, 'A', 0);
  t.observe(3, 'A', 100);
  assert.equal(t.observe(3, 'D', 200), null);
  assert.equal(t.observe(3, null, 300), null);
  assert.equal(t.observe(3, 'C', 400), null);
  assert.equal(t.get(3).accepted, 'A');
});

test('the last stable answer wins', () => {
  const t = new StabilityTracker({ minReads: 2, minMs: 0 });
  t.observe(3, 'A', 0);
  t.observe(3, 'A', 100);
  t.observe(3, 'C', 200);
  assert.deepEqual(t.observe(3, 'C', 300), { card: 3, answer: 'C', previous: 'A', t: 300 });
});

test('frames without the card do not break the streak or clear the answer', () => {
  const t = new StabilityTracker({ minReads: 2, minMs: 0 });
  t.observe(9, 'D', 0);
  // card 9 missing from several frames; other cards keep reading
  t.observe(4, 'A', 100);
  t.observe(4, 'A', 200);
  assert.equal(t.observe(9, 'D', 900).answer, 'D');
  assert.deepEqual([...t.accepted()].sort(), [[4, 'A'], [9, 'D']]);
});

test('null reads are never accepted', () => {
  const t = new StabilityTracker({ minReads: 2, minMs: 0 });
  t.observe(2, null, 0);
  t.observe(2, null, 100);
  t.observe(2, null, 200);
  assert.equal(t.get(2).accepted, null);
  assert.equal(t.accepted().size, 0);
});

test('reset clears everything', () => {
  const t = new StabilityTracker({ minReads: 1, minMs: 0 });
  t.observe(5, 'B', 0);
  t.reset();
  assert.equal(t.get(5), null);
});
