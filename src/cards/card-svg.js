// Card artwork as SVG, sized in inches. Rendered in the browser and printed at 100%.
//
// Front of one square card (side S):
//   - a letter band of width `band` on every edge: A top, B right, C bottom, D left, each letter's
//     top pointing outward so it reads upright when that edge is held on top
//   - inside the band, a white quiet zone of `quietZone` modules, then the QR symbol
//   - card number in the top-left corner; a small wordmark in the bottom band
//
// Back (the side the student sees while holding the card up): the same letters on the same
// physical edges, so the student's answer reads at the top on their side too. Seen from behind,
// the front's right edge is on the left, so the back has A top, B left, C bottom, D right. Printed
// two-sided with "flip on long edge", a centered card's back lands behind its front.

import qrcode from '../../vendor/qrcode-generator/qrcode.mjs';
import { makeCardPayload } from '../scan/payload.js';

export const PAPER = {
  letter: { w: 8.5, h: 11, css: 'letter portrait', label: 'US Letter' },
  tabloid: { w: 11, h: 17, css: '11in 17in', label: 'Tabloid 11×17' },
};

export const PRINTER_MARGIN = 0.25; // inches most printers cannot reach

// Card cells per sheet. Standard puts two cards on one Letter sheet (top and bottom halves).
export const LAYOUTS = {
  standard: { paper: 'letter', perSheet: 2, band: 0.5, label: 'Standard (2 per Letter sheet)' },
  large: { paper: 'letter', perSheet: 1, band: 0.6, label: 'Large (1 per Letter sheet)' },
  tabloid: { paper: 'tabloid', perSheet: 1, band: 0.7, label: 'Tabloid (1 per 11×17 sheet)' },
};

/** Where each card sits on its sheet, and the resulting QR size. All values in inches. */
export function cardGeometry(layoutKey, quietZone = 4, version = 1) {
  const layout = LAYOUTS[layoutKey];
  const paper = PAPER[layout.paper];
  const cellH = paper.h / layout.perSheet;
  const side = Math.min(paper.w, cellH) - 2 * PRINTER_MARGIN;
  const modules = 17 + 4 * version;
  const inner = side - 2 * layout.band;
  const moduleIn = inner / (modules + 2 * quietZone);
  const cells = Array.from({ length: layout.perSheet }, (_, i) => ({
    x: (paper.w - side) / 2,
    y: i * cellH + (cellH - side) / 2,
  }));
  return { layout, paper, side, band: layout.band, quietZone, modules, moduleIn, qrIn: moduleIn * modules, cells };
}

/**
 * Theoretical maximum reading distance in feet (handoff section 5):
 * d = (H * w) / (modules * p * 2 * tan(FOV/2)), with w the symbol width in inches.
 */
export function maxDistanceFt(qrIn, { hPixels, fovDeg = 60, ppm = 3, modules = 21 }) {
  return (hPixels * qrIn) / (modules * ppm * 2 * Math.tan((fovDeg * Math.PI) / 360)) / 12;
}

function qrPath(payload, ec) {
  const qr = qrcode(1, ec);
  qr.addData(payload, 'Alphanumeric');
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  }
  return { d, n };
}

/** An edge letter with outward-pointing triangles ("this edge up"), centered at (x, y). */
function letterSvg(ch, x, y, rot, fs) {
  return `<g data-letter="${ch}" transform="translate(${x} ${y}) rotate(${rot})">` +
    `<text x="0" y="0" text-anchor="middle" dominant-baseline="central" font-size="${fs}" font-weight="800" fill="#000">${ch}</text>` +
    `<path d="M${fs * 0.55} ${fs * 0.12} l${fs * 0.22} ${-fs * 0.3} l${fs * 0.22} ${fs * 0.3} z" fill="#000"/>` +
    `<path d="M${-fs * 0.99} ${fs * 0.12} l${fs * 0.22} ${-fs * 0.3} l${fs * 0.22} ${fs * 0.3} z" fill="#000"/>` +
    `</g>`;
}

/** SVG markup for one card, drawn in a coordinate system of inches with the origin at the card's top-left. */
export function cardSvg(number, geo, { ec = 'Q', showNumber = true } = {}) {
  const { side, band, quietZone, moduleIn } = geo;
  const { d, n } = qrPath(makeCardPayload(number), ec);
  const qrOrigin = band + quietZone * moduleIn;
  const mid = side / 2;
  const fs = band * 0.72; // letter font size
  const letter = (ch, x, y, rot) => letterSvg(ch, x, y, rot, fs);
  const numSize = band * 0.62;
  const markSize = Math.max(0.09, band * 0.18);
  return (
    `<g font-family="Arial, Helvetica, sans-serif">` +
    `<rect x="0" y="0" width="${side}" height="${side}" fill="#fff"/>` +
    `<g transform="translate(${qrOrigin} ${qrOrigin}) scale(${moduleIn})"><path d="${d}" fill="#000" shape-rendering="crispEdges"/></g>` +
    letter('A', mid, band / 2, 0) +
    letter('B', side - band / 2, mid, 90) +
    letter('C', mid, side - band / 2, 180) +
    letter('D', band / 2, mid, 270) +
    (showNumber
      ? `<text x="${band * 0.18}" y="${band * 0.5}" dominant-baseline="central" font-size="${numSize}" font-weight="800" fill="#000">${number}</text>`
      : '') +
    `<text x="${band * 0.18}" y="${side - band / 2}" dominant-baseline="central" font-size="${markSize}" font-weight="700" fill="#636263">Hands Up · Roy-Hart</text>` +
    `</g>` +
    `<!-- ${n}x${n} modules -->`
  );
}

/**
 * SVG markup for the back of one card (same coordinate system as cardSvg): a big card number so
 * students find their own card, the edge letters mirrored for the holder, and the logo.
 */
export function cardBackSvg(number, geo, { logoHref = '' } = {}) {
  const { side, band } = geo;
  const mid = side / 2;
  const fs = band * 0.72;
  const numSize = side * 0.3;
  const small = Math.max(0.12, side * 0.028);
  const logo = side * 0.13;
  const markY = side - band - small * 0.5; // wordmark baseline, just inside the C band
  const logoY = markY - small * 1.5 - logo;
  return (
    `<g font-family="Arial, Helvetica, sans-serif">` +
    `<rect x="0" y="0" width="${side}" height="${side}" fill="#fff"/>` +
    letterSvg('A', mid, band / 2, 0, fs) +
    letterSvg('B', band / 2, mid, 270, fs) +
    letterSvg('C', mid, side - band / 2, 180, fs) +
    letterSvg('D', side - band / 2, mid, 90, fs) +
    `<text x="${mid}" y="${mid - numSize * 0.62}" text-anchor="middle" font-size="${small * 1.2}" font-weight="700" fill="#636263" letter-spacing="0.08em">CARD</text>` +
    `<text x="${mid}" y="${mid}" text-anchor="middle" dominant-baseline="central" font-size="${numSize}" font-weight="900" fill="#2b1d47">${number}</text>` +
    `<text x="${mid}" y="${mid + numSize * 0.62}" text-anchor="middle" font-size="${small}" fill="#636263">Turn the card so your answer is on top.</text>` +
    (logoHref ? `<image href="${logoHref}" x="${mid - logo / 2}" y="${logoY}" width="${logo}" height="${logo}"/>` : '') +
    `<text x="${mid}" y="${markY}" text-anchor="middle" font-size="${small}" font-weight="800" fill="#4a2f78">Hands Up · Roy-Hart</text>` +
    `</g>`
  );
}
