// Print sheets for a set of cards: fronts, optionally interleaved with backs for two-sided printing
// ("flip on long edge"). Pure string building, so it is unit tested in Node.

import { LAYOUTS, cardGeometry, cardSvg, cardBackSvg } from './card-svg.js';
import { CARD_MIN, CARD_MAX } from '../scan/payload.js';

/** "1-40", "3, 17", "5-8, 12" -> sorted, de-duplicated card numbers. Throws RangeError for bad input. */
export function parseCardList(text) {
  const out = new Set();
  const parts = String(text || '').split(/[\s,;]+/).filter(Boolean);
  if (!parts.length) throw new RangeError('List at least one card number.');
  for (const part of parts) {
    const m = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);
    if (!m) throw new RangeError(`"${part}" is not a card number or range.`);
    let [a, b] = [Number(m[1]), Number(m[2] || m[1])];
    if (a > b) [a, b] = [b, a];
    if (a < CARD_MIN || b > CARD_MAX) throw new RangeError(`Cards go from ${CARD_MIN} to ${CARD_MAX}.`);
    for (let n = a; n <= b; n++) out.add(n);
  }
  return [...out].sort((x, y) => x - y);
}

/** [1, 2, 3, 5, 7, 8] -> "1-3, 5, 7-8". */
export function compressNumbers(numbers) {
  const s = [...new Set(numbers)].sort((a, b) => a - b);
  const runs = [];
  for (let i = 0; i < s.length; i++) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    runs.push(j > i ? `${s[i]}-${s[j]}` : `${s[i]}`);
    i = j;
  }
  return runs.join(', ');
}

function cropMarks(x, y, s) {
  const L = 0.18; // mark length, outside the card
  const g = 0.06; // gap from the card edge
  let p = '';
  for (const [cx, cy, dx, dy] of [[x, y, -1, -1], [x + s, y, 1, -1], [x, y + s, -1, 1], [x + s, y + s, 1, 1]]) {
    p += `M${cx + dx * g} ${cy}h${dx * L}M${cx} ${cy + dy * g}v${dy * L}`;
  }
  return `<path d="${p}" stroke="#000" stroke-width="0.01" fill="none"/>` +
    `<rect x="${x}" y="${y}" width="${s}" height="${s}" fill="none" stroke="#bbb" stroke-width="0.008" stroke-dasharray="0.08 0.08"/>`;
}

/** A 1-inch bar so the teacher can check the printer did not scale the page. */
function calibration(geo, label) {
  const { paper } = geo;
  // Standard sheets have no room below the second card; there the bar goes in the left margin.
  const sideMargin = geo.cells[0].x >= 1.4;
  const by = sideMargin ? paper.h - 0.7 : paper.h - 0.45;
  return `<g font-family="Arial, sans-serif" font-size="0.1" fill="#636263">` +
    `<path d="M0.35 ${by}h1M0.35 ${by - 0.06}v0.12M1.35 ${by - 0.06}v0.12" stroke="#000" stroke-width="0.012" fill="none"/>` +
    (sideMargin
      ? `<text x="0.85" y="${by + 0.2}" text-anchor="middle">1 in</text><text transform="translate(0.6 ${paper.h / 2}) rotate(-90)" text-anchor="middle">${label}</text>`
      : `<text x="1.45" y="${by}" dominant-baseline="central">1 in · ${label}</text>`) +
    `</g>`;
}

function sheet(paper, body, side) {
  return `<div class="sheet ${side}" style="width:${paper.w}in;height:${paper.h}in">` +
    `<svg xmlns="http://www.w3.org/2000/svg" width="${paper.w}in" height="${paper.h}in" viewBox="0 0 ${paper.w} ${paper.h}">${body}</svg></div>`;
}

/**
 * @param {object} o
 * @param {string} o.layoutKey 'standard' | 'large' | 'tabloid'
 * @param {number[]} o.numbers card numbers to print, in order
 * @param {string} [o.ec] QR error correction ('Q' unless testing)
 * @param {number} [o.quietZone] modules (4 unless testing)
 * @param {boolean} [o.guides] cut guides and crop marks on the fronts
 * @param {boolean} [o.backs] a back page after every front page, for two-sided printing
 * @param {string} [o.label] printed beside the 1-inch bar
 * @param {string} [o.logoHref] image for the card backs
 * @returns {{pages: string[], geo: object, sheets: number}}
 */
export function buildSheets({ layoutKey, numbers, ec = 'Q', quietZone = 4, guides = true, backs = false, label, logoHref = '' }) {
  const geo = cardGeometry(layoutKey, quietZone);
  const { paper } = geo;
  const perSheet = geo.cells.length;
  const tag = label || LAYOUTS[layoutKey].label;
  const pages = [];
  for (let i = 0; i < numbers.length; i += perSheet) {
    const group = numbers.slice(i, i + perSheet);
    let front = '';
    let back = '';
    group.forEach((n, j) => {
      const { x, y } = geo.cells[j];
      front += `<g transform="translate(${x} ${y})">${cardSvg(n, geo, { ec })}</g>`;
      if (guides) front += cropMarks(x, y, geo.side);
      // Cells are centered left-to-right, so "flip on long edge" puts each back behind its front.
      back += `<g transform="translate(${x} ${y})">${cardBackSvg(n, geo, { logoHref })}</g>`;
    });
    if (perSheet === 2 && guides) front += `<path d="M0 ${paper.h / 2}h${paper.w}" stroke="#bbb" stroke-width="0.008" stroke-dasharray="0.08 0.08"/>`;
    front += calibration(geo, tag);
    pages.push(sheet(paper, front, 'front'));
    if (backs) pages.push(sheet(paper, back, 'back'));
  }
  return { pages, geo, sheets: Math.ceil(numbers.length / perSheet) };
}
