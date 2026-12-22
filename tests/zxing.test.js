// End-to-end orientation check against the real vendored decoder: render rotated (and mirrored)
// cards, decode them with zxing-wasm, and confirm each card reads as the right answer.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import qrcode from '../vendor/qrcode-generator/qrcode.mjs';
import { prepareZXingModule, readBarcodes } from '../vendor/zxing-wasm/reader/index.js';
import { analyzeQuad, answerFor, modulesForVersion } from '../src/scan/orientation.js';
import { makeCardPayload, parseCardPayload } from '../src/scan/payload.js';
import { symbolCorners } from '../src/scan/zxing-result.js';

before(async () => {
  await prepareZXingModule({
    overrides: { wasmBinary: fs.readFileSync(new URL('../vendor/zxing-wasm/reader/zxing_reader.wasm', import.meta.url)) },
    fireImmediately: true,
  });
});

/** Draw card `n` (QR plus 4-module quiet zone) rotated `deg` clockwise about (cx, cy). */
function drawCard(img, W, n, ppm, cx, cy, deg, mirror) {
  const q = qrcode(1, 'Q');
  q.addData(makeCardPayload(n), 'Alphanumeric');
  q.make();
  const m = q.getModuleCount();
  const half = ((m + 8) * ppm) / 2;
  const r = (deg * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const reach = Math.ceil(half * Math.SQRT2) + 2;
  for (let y = cy - reach; y <= cy + reach; y++) {
    for (let x = cx - reach; x <= cx + reach; x++) {
      const dx = mirror ? cx - x : x - cx;
      const dy = y - cy;
      const sx = cos * dx + sin * dy + half;
      const sy = -sin * dx + cos * dy + half;
      if (sx < 0 || sy < 0 || sx >= 2 * half || sy >= 2 * half) continue;
      const mx = Math.floor(sx / ppm) - 4;
      const my = Math.floor(sy / ppm) - 4;
      const v = mx >= 0 && my >= 0 && mx < m && my < m && q.isDark(my, mx) ? 20 : 235;
      const i = (y * W + x) * 4;
      img[i] = img[i + 1] = img[i + 2] = v;
    }
  }
}

async function decodeScene(cards, { mirror = false, ppm = 6, W = 1920, H = 1080 } = {}) {
  const data = new Uint8ClampedArray(W * H * 4).fill(128);
  for (const c of cards) drawCard(data, W, c.n, ppm, c.x, c.y, c.deg, mirror);
  const results = await readBarcodes({ width: W, height: H, data }, { formats: ['QRCode'], tryHarder: true, maxNumberOfSymbols: 40, tryRotate: false, tryInvert: false });
  return results.filter((r) => r.isValid);
}

// [rotation clockwise, expected answer]; null means tilted too far to trust.
const CASES = [[0, 'A'], [90, 'D'], [180, 'C'], [270, 'B'], [15, 'A'], [105, 'D'], [200, 'C'], [255, 'B'], [-20, 'A'], [35, null], [125, null], [340, 'A']];
const layout = () => CASES.map(([deg], i) => ({ n: i + 1, deg, x: 180 + (i % 6) * 300, y: 250 + Math.floor(i / 6) * 500 }));

for (const mirror of [false, true]) {
  test(`decoded cards map to the right answer (${mirror ? 'mirrored camera' : 'normal camera'})`, async () => {
    const found = await decodeScene(layout(), { mirror });
    assert.equal(found.length, CASES.length);
    for (const r of found) {
      const card = parseCardPayload(r.text).number;
      const a = analyzeQuad(symbolCorners(r), modulesForVersion(r.version));
      assert.equal(a.mirrored, mirror, `card ${card} mirrored flag`);
      assert.equal(answerFor(a), CASES[card - 1][1], `card ${card} rotated ${CASES[card - 1][0]}°`);
      assert.ok(Math.abs(a.ppm - 6) < 0.3, `card ${card} px/module ${a.ppm}`);
    }
  });
}

test('thirty cards decode from one 1080p frame', async () => {
  const cards = Array.from({ length: 30 }, (_, i) => ({ n: i + 1, deg: [0, 90, 180, 270][i % 4], x: 80 + (i % 10) * 170, y: 120 + Math.floor(i / 10) * 300 }));
  const found = await decodeScene(cards, { ppm: 3 });
  assert.equal(found.length, 30);
});
