import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCardList, compressNumbers, buildSheets } from '../src/cards/sheets.js';
import { cardGeometry, cardSvg, cardBackSvg } from '../src/cards/card-svg.js';

test('card lists: single numbers, ranges, any separators, sorted and de-duplicated', () => {
  assert.equal(parseCardList('1-40').length, 40);
  assert.deepEqual(parseCardList('17'), [17]);
  assert.deepEqual(parseCardList('3, 17'), [3, 17]);
  assert.deepEqual(parseCardList('12; 5-8 6'), [5, 6, 7, 8, 12]);
  assert.deepEqual(parseCardList('8-5'), [5, 6, 7, 8]);
  for (const bad of ['', '0', '41', '5-41', 'abc', '3,x']) assert.throws(() => parseCardList(bad), RangeError, bad);
});

test('number lists compress to ranges', () => {
  assert.equal(compressNumbers([1, 2, 3, 5, 7, 8]), '1-3, 5, 7-8');
  assert.equal(compressNumbers([4]), '4');
  assert.equal(compressNumbers([3, 1, 2, 2]), '1-3');
  assert.deepEqual(parseCardList(compressNumbers([1, 2, 3, 9, 10, 28])), [1, 2, 3, 9, 10, 28]);
});

const pageKinds = (out) => out.pages.map((p) => /class="sheet (front|back)"/.exec(p)[1]);
const cardsOn = (page) => [...page.matchAll(/>(\d+)<\/text>/g)].map((m) => Number(m[1]));

test('Large: one card per sheet; backs interleave after each front', () => {
  const plain = buildSheets({ layoutKey: 'large', numbers: [3, 17, 20] });
  assert.equal(plain.sheets, 3);
  assert.deepEqual(pageKinds(plain), ['front', 'front', 'front']);
  const duplex = buildSheets({ layoutKey: 'large', numbers: [3, 17, 20], backs: true });
  assert.deepEqual(pageKinds(duplex), ['front', 'back', 'front', 'back', 'front', 'back']);
  assert.deepEqual(cardsOn(duplex.pages[3]), [17], 'the back of card 17 follows its front');
});

test('Standard: two cards per sheet, and a back page carries the same two cards', () => {
  const out = buildSheets({ layoutKey: 'standard', numbers: [1, 2, 3], backs: true });
  assert.equal(out.sheets, 2);
  assert.deepEqual(pageKinds(out), ['front', 'back', 'front', 'back']);
  assert.deepEqual(cardsOn(out.pages[0]), [1, 2]);
  assert.deepEqual(cardsOn(out.pages[1]), [1, 2]);
  assert.deepEqual(cardsOn(out.pages[3]), [3]);
});

test('cards sit centered left-to-right, so a long-edge flip puts each back behind its front', () => {
  for (const key of ['standard', 'large', 'tabloid']) {
    const g = cardGeometry(key);
    for (const c of g.cells) assert.ok(Math.abs(c.x + g.side / 2 - g.paper.w / 2) < 1e-9, key);
  }
});

/** Where each edge letter is drawn: {A: {x, y, rot}, ...} */
const letters = (svg) => Object.fromEntries([...svg.matchAll(/data-letter="([ABCD])" transform="translate\(([\d.]+) ([\d.]+)\) rotate\((\d+)\)"/g)]
  .map((m) => [m[1], { x: Number(m[2]), y: Number(m[3]), rot: Number(m[4]) }]));

test('fronts: A top, B right, C bottom, D left; backs mirror left and right for the student holding the card', () => {
  const g = cardGeometry('large');
  const mid = g.side / 2;
  const front = letters(cardSvg(7, g));
  assert.ok(front.A.y < mid && front.C.y > mid && front.B.x > mid && front.D.x < mid);
  const back = letters(cardBackSvg(7, g));
  assert.ok(back.A.y < mid && back.C.y > mid, 'top and bottom stay put');
  assert.ok(back.B.x < mid && back.D.x > mid, 'B and D swap sides');
  // Each letter reads upright when its edge is held on top: its top points outward.
  assert.deepEqual([front.A.rot, front.B.rot, front.C.rot, front.D.rot], [0, 90, 180, 270]);
  assert.deepEqual([back.A.rot, back.B.rot, back.C.rot, back.D.rot], [0, 270, 180, 90]);
});
