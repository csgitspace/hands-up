// QR codes for join links, drawn as SVG with the vendored generator.

import qrcode from '../../vendor/qrcode-generator/qrcode.mjs';

export function qrSvg(text, { ec = 'M', margin = 2, label = 'QR code' } = {}) {
  const q = qrcode(0, ec);
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + margin} ${r + margin}h1v1h-1z`;
  const size = n + margin * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="${label}">` +
    `<rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

/** The join link a phone camera or the Hands Up scanner can open (live pages sit at the site root). */
export function joinUrl(code, role = 'scan') {
  return new URL(`join.html?c=${encodeURIComponent(code)}${role === 'present' ? '&r=present' : ''}`, location.href).href;
}

/** A join code from a scanned QR text, or null. */
export function joinCodeFrom(text) {
  const m = /join\.html\?c=([A-Za-z]{4})\b/.exec(String(text || ''));
  return m ? m[1].toUpperCase() : null;
}
