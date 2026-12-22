import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeQuad, answerFor, modulesForVersion, ANSWER_BY_ROTATION_SWAPPED } from '../src/scan/orientation.js';

// An upright 210 px square symbol whose top-left corner is at (100, 100).
const S = 210;
const upright = {
  topLeft: { x: 100, y: 100 },
  topRight: { x: 100 + S, y: 100 },
  bottomRight: { x: 100 + S, y: 100 + S },
  bottomLeft: { x: 100, y: 100 + S },
};

/** Rotate a quad clockwise (image coords, y down) about its center. */
function rotate(quad, deg) {
  const c = { x: 100 + S / 2, y: 100 + S / 2 };
  const r = (deg * Math.PI) / 180;
  const f = (p) => ({
    x: c.x + (p.x - c.x) * Math.cos(r) - (p.y - c.y) * Math.sin(r),
    y: c.y + (p.x - c.x) * Math.sin(r) + (p.y - c.y) * Math.cos(r),
  });
  return { topLeft: f(quad.topLeft), topRight: f(quad.topRight), bottomRight: f(quad.bottomRight), bottomLeft: f(quad.bottomLeft) };
}

/** Mirror a quad horizontally, as a mirrored camera image would. */
function mirror(quad) {
  const f = (p) => ({ x: 1000 - p.x, y: p.y });
  return { topLeft: f(quad.topLeft), topRight: f(quad.topRight), bottomRight: f(quad.bottomRight), bottomLeft: f(quad.bottomLeft) };
}

test('clockwise rotation maps to the letter on top', () => {
  assert.equal(answerFor(analyzeQuad(rotate(upright, 0))), 'A');
  assert.equal(answerFor(analyzeQuad(rotate(upright, 90))), 'D');
  assert.equal(answerFor(analyzeQuad(rotate(upright, 180))), 'C');
  assert.equal(answerFor(analyzeQuad(rotate(upright, 270))), 'B');
});

test('tilt within 25 degrees snaps to the nearest quarter turn', () => {
  assert.equal(answerFor(analyzeQuad(rotate(upright, 20))), 'A');
  assert.equal(answerFor(analyzeQuad(rotate(upright, -20))), 'A');
  assert.equal(answerFor(analyzeQuad(rotate(upright, 112))), 'D');
  assert.equal(answerFor(analyzeQuad(rotate(upright, 250))), 'B');
});

test('tilt beyond the limit is rejected', () => {
  const a = analyzeQuad(rotate(upright, 40));
  assert.ok(Math.abs(a.tilt - 40) < 1e-9);
  assert.equal(answerFor(a), null);
  assert.equal(answerFor(analyzeQuad(rotate(upright, 135))), null);
  assert.equal(answerFor(a, { maxTilt: 45 }), 'A');
});

test('signed tilt wraps around zero', () => {
  const a = analyzeQuad(rotate(upright, 350));
  assert.equal(a.snapped, 0);
  assert.ok(Math.abs(a.tilt + 10) < 1e-9);
});

test('a mirrored image is detected and still yields the right answer', () => {
  for (const [deg, letter] of [[0, 'A'], [90, 'D'], [180, 'C'], [270, 'B']]) {
    const a = analyzeQuad(mirror(rotate(upright, deg)));
    assert.equal(a.mirrored, true, `mirrored at ${deg}`);
    assert.equal(answerFor(a), letter, `answer at ${deg}`);
  }
  assert.equal(analyzeQuad(upright).mirrored, false);
});

test('pixels per module comes from the side length', () => {
  const a = analyzeQuad(upright, 21);
  assert.equal(a.side, S);
  assert.equal(a.ppm, 10);
  assert.deepEqual(a.center, { x: 205, y: 205 });
});

test('module count follows the QR version', () => {
  assert.equal(modulesForVersion('1'), 21);
  assert.equal(modulesForVersion(2), 25);
  assert.equal(modulesForVersion(''), 21);
  assert.equal(modulesForVersion(undefined), 21);
});

test('the swapped mapping exchanges B and D only', () => {
  assert.equal(answerFor(analyzeQuad(rotate(upright, 90)), { mapping: ANSWER_BY_ROTATION_SWAPPED }), 'B');
  assert.equal(answerFor(analyzeQuad(rotate(upright, 270)), { mapping: ANSWER_BY_ROTATION_SWAPPED }), 'D');
  assert.equal(answerFor(analyzeQuad(rotate(upright, 180)), { mapping: ANSWER_BY_ROTATION_SWAPPED }), 'C');
});
