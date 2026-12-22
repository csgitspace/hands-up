// Phase 0 test-card printer.

import { LAYOUTS, cardGeometry, cardSvg, maxDistanceFt } from '../cards/card-svg.js';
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

function cropMarks(x, y, s) {
  const L = 0.18; // crop mark length, drawn outside the card
  const g = 0.06; // gap from the card edge
  let p = '';
  for (const [cx, cy, dx, dy] of [[x, y, -1, -1], [x + s, y, 1, -1], [x, y + s, -1, 1], [x + s, y + s, 1, 1]]) {
    p += `M${cx + dx * g} ${cy}h${dx * L}M${cx} ${cy + dy * g}v${dy * L}`;
  }
  return `<path d="${p}" stroke="#000" stroke-width="0.01" fill="none"/>` +
    `<rect x="${x}" y="${y}" width="${s}" height="${s}" fill="none" stroke="#bbb" stroke-width="0.008" stroke-dasharray="0.08 0.08"/>`;
}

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
  const { paper } = geo;
  $('pageSize').textContent = `@page { size: ${paper.css}; margin: 0; }`;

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
  const perSheet = geo.cells.length;
  const sheets = [];
  for (let i = 0; i < numbers.length; i += perSheet) {
    const group = numbers.slice(i, i + perSheet);
    let body = '';
    group.forEach((n, j) => {
      const { x, y } = geo.cells[j];
      body += `<g transform="translate(${x} ${y})">${cardSvg(n, geo, { ec })}</g>`;
      if (guides) body += cropMarks(x, y, geo.side);
    });
    if (perSheet === 2 && guides) body += `<path d="M0 ${paper.h / 2}h${paper.w}" stroke="#bbb" stroke-width="0.008" stroke-dasharray="0.08 0.08"/>`;
    // 1-inch calibration bar to check the printer did not scale the page. Standard sheets have no
    // room below the second card, so there the bar and label go in the left margin instead.
    const label = `${LAYOUTS[layoutKey].label} · EC ${ec} · QZ ${qz}`;
    const sideMargin = geo.cells[0].x >= 1.4;
    const by = sideMargin ? paper.h - 0.7 : paper.h - 0.45;
    body += `<g font-family="Arial, sans-serif" font-size="0.1" fill="#636263">` +
      `<path d="M0.35 ${by}h1M0.35 ${by - 0.06}v0.12M1.35 ${by - 0.06}v0.12" stroke="#000" stroke-width="0.012" fill="none"/>` +
      (sideMargin
        ? `<text x="0.85" y="${by + 0.2}" text-anchor="middle">1 in</text>` +
          `<text transform="translate(0.6 ${paper.h / 2}) rotate(-90)" text-anchor="middle">${label}</text>`
        : `<text x="1.45" y="${by}" dominant-baseline="central">1 in · ${label}</text>`) +
      `</g>`;
    sheets.push(
      `<div class="sheet" style="width:${paper.w}in;height:${paper.h}in">` +
      `<svg xmlns="http://www.w3.org/2000/svg" width="${paper.w}in" height="${paper.h}in" viewBox="0 0 ${paper.w} ${paper.h}">${body}</svg></div>`,
    );
  }
  $('sheets').innerHTML = sheets.join('');
  $('count').textContent = `${numbers.length} cards on ${sheets.length} ${paper.label} sheet${sheets.length === 1 ? '' : 's'}`;
}

for (const id of ['selLayout', 'selEc', 'selQz', 'inFrom', 'inTo', 'chkGuides']) $(id).addEventListener('change', render);
$('btnPrint').addEventListener('click', () => window.print());
render();
