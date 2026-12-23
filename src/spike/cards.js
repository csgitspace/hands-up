// Phase 0 test-card printer: like the real card printer (cards.html), plus error-correction and
// quiet-zone options and the expected reading distance for each size.

import { LAYOUTS, cardGeometry, maxDistanceFt } from '../cards/card-svg.js';
import { buildSheets } from '../cards/sheets.js';
import { CARD_MIN, CARD_MAX } from '../scan/payload.js';

const $ = (id) => document.getElementById(id);
const KEY = 'handsup.spike.cards';

for (const [key, l] of Object.entries(LAYOUTS)) $('selLayout').add(new Option(l.label, key));

try {
  const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
  for (const id of ['selLayout', 'selEc', 'selQz', 'inFrom', 'inTo']) if (saved[id]) $(id).value = saved[id];
  if ('chkGuides' in saved) $('chkGuides').checked = saved.chkGuides;
} catch { /* defaults */ }

const fmt = (x, d = 2) => x.toFixed(d);

function render() {
  const layoutKey = $('selLayout').value;
  const ec = $('selEc').value;
  const qz = Number($('selQz').value);
  const from = Math.max(CARD_MIN, Math.min(CARD_MAX, Number($('inFrom').value) || CARD_MIN));
  const to = Math.max(from, Math.min(CARD_MAX, Number($('inTo').value) || CARD_MAX));
  const guides = $('chkGuides').checked;
  try {
    localStorage.setItem(KEY, JSON.stringify({ selLayout: layoutKey, selEc: ec, selQz: String(qz), inFrom: String(from), inTo: String(to), chkGuides: guides }));
  } catch { /* not remembered */ }

  const geo = cardGeometry(layoutKey, qz);
  $('pageSize').textContent = `@page { size: ${geo.paper.css}; margin: 0; }`;
  const d1080 = maxDistanceFt(geo.qrIn, { hPixels: 1920 });
  const d4k = maxDistanceFt(geo.qrIn, { hPixels: 3840 });
  $('geo').innerHTML = [
    ['Card', `${fmt(geo.side, 1)} in square`],
    ['QR symbol', `${fmt(geo.qrIn)} in`],
    ['Module', `${fmt(geo.moduleIn * 25.4, 1)} mm`],
    ['Max distance, 1080p', `≈ ${fmt(d1080, 1)} ft`],
    ['Max distance, 4K', `≈ ${fmt(d4k, 1)} ft`],
  ].map(([k, v]) => `<div><div class="k">${k}</div><div class="v">${v}</div></div>`).join('');
  $('note').innerHTML = `Distances use the handoff's formula: 60° field of view and 3 px per module. Real cards held at an angle do about 30% worse. ` +
    `The handoff's 4 in Standard and 7 in Large QR sizes don't fit on Letter paper once you add a 4-module quiet zone and the letter edges. These are the largest that fit.`;

  const numbers = [];
  for (let n = from; n <= to; n++) numbers.push(n);
  const out = buildSheets({ layoutKey, numbers, ec, quietZone: qz, guides, label: `${LAYOUTS[layoutKey].label} · EC ${ec} · QZ ${qz}` });
  $('sheets').innerHTML = out.pages.join('');
  $('count').textContent = `${numbers.length} cards on ${out.sheets} ${geo.paper.label} sheet${out.sheets === 1 ? '' : 's'}`;
}

for (const id of ['selLayout', 'selEc', 'selQz', 'inFrom', 'inTo', 'chkGuides']) $(id).addEventListener('change', render);
$('btnPrint').addEventListener('click', () => window.print());
render();
