// Decoder worker. Receives frames (ImageBitmap, or ImageData when OffscreenCanvas is missing) and
// returns every QR symbol found, with corner positions in full-frame pixels.
//
// Pass 1 decodes the full frame. Pass 2 (optional) decodes an overlapping tile grid at native
// resolution, which finds small or distant cards that pass 1 misses.

import { prepareZXingModule, readBarcodes } from '../../vendor/zxing-wasm/reader/index.js';
import { symbolCorners } from './zxing-result.js';

const WASM_URL = new URL('../../vendor/zxing-wasm/reader/zxing_reader.wasm', import.meta.url).href;

let zxingReady = null;
let canvas = null;
let ctx = null;
let nativeDetector = null;

function loadZxing() {
  // Override locateFile: the library's default points at a CDN, and Pages must work without one.
  zxingReady ||= prepareZXingModule({
    overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? WASM_URL : prefix + path) },
    fireImmediately: true,
  });
  return zxingReady;
}

async function nativeSupported() {
  if (typeof self.BarcodeDetector === 'undefined') return false;
  try {
    return (await self.BarcodeDetector.getSupportedFormats()).includes('qr_code');
  } catch {
    return false;
  }
}

function frameToImageData(msg) {
  if (msg.imageData) return msg.imageData;
  const bmp = msg.bitmap;
  if (!canvas || canvas.width !== bmp.width || canvas.height !== bmp.height) {
    canvas = new OffscreenCanvas(bmp.width, bmp.height);
    ctx = canvas.getContext('2d', { willReadFrequently: true });
  }
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

function crop(src, x, y, w, h) {
  const out = new ImageData(w, h);
  const rowBytes = w * 4;
  for (let row = 0; row < h; row++) {
    const start = ((y + row) * src.width + x) * 4;
    out.data.set(src.data.subarray(start, start + rowBytes), row * rowBytes);
  }
  return out;
}

function tileRects(width, height, cols, rows, overlap) {
  const tw = Math.ceil(width / cols);
  const th = Math.ceil(height / rows);
  const ox = Math.round(tw * overlap);
  const oy = Math.round(th * overlap);
  const rects = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = Math.max(0, c * tw - ox);
      const y = Math.max(0, r * th - oy);
      rects.push({ x, y, w: Math.min(width, (c + 1) * tw + ox) - x, h: Math.min(height, (r + 1) * th + oy) - y });
    }
  }
  return rects;
}

function plainZxing(r, dx, dy, pass) {
  return {
    text: r.text,
    position: symbolCorners(r, dx, dy),
    version: r.version,
    ecLevel: r.ecLevel,
    rotation: r.rotation,
    isMirrored: r.isMirrored,
    pass,
  };
}

function plainNative(d) {
  // cornerPoints are clockwise from the symbol's top-left.
  const [tl, tr, br, bl] = d.cornerPoints;
  return { text: d.rawValue, position: { topLeft: tl, topRight: tr, bottomRight: br, bottomLeft: bl }, version: '', ecLevel: '', rotation: null, isMirrored: false, pass: 1 };
}

async function decodeZxing(imageData, o) {
  const opts = {
    formats: ['QRCode'],
    tryHarder: o.tryHarder,
    tryDownscale: o.tryDownscale,
    tryRotate: false,
    tryInvert: false,
    binarizer: o.binarizer,
    maxNumberOfSymbols: o.maxSymbols,
  };
  const t0 = performance.now();
  const found = new Map();
  for (const r of await readBarcodes(imageData, opts)) {
    if (r.isValid && !found.has(r.text)) found.set(r.text, plainZxing(r, 0, 0, 1));
  }
  const t1 = performance.now();

  let tiles = 0;
  if (o.tileMode === 'always' || (o.tileMode === 'auto' && found.size < o.expected)) {
    for (const rect of tileRects(imageData.width, imageData.height, o.tileCols, o.tileRows, o.tileOverlap)) {
      const part = crop(imageData, rect.x, rect.y, rect.w, rect.h);
      for (const r of await readBarcodes(part, opts)) {
        if (r.isValid && !found.has(r.text)) found.set(r.text, plainZxing(r, rect.x, rect.y, 2));
      }
      tiles++;
    }
  }
  return { results: [...found.values()], pass1Ms: t1 - t0, pass2Ms: performance.now() - t1, tiles };
}

async function decodeNative(source) {
  nativeDetector ||= new self.BarcodeDetector({ formats: ['qr_code'] });
  const t0 = performance.now();
  const found = await nativeDetector.detect(source);
  return { results: found.map(plainNative), pass1Ms: performance.now() - t0, pass2Ms: 0, tiles: 0 };
}

self.onmessage = async (e) => {
  const msg = e.data;
  try {
    if (msg.type === 'init') {
      await loadZxing();
      self.postMessage({ type: 'ready', offscreen: typeof OffscreenCanvas !== 'undefined', native: await nativeSupported() });
      return;
    }
    if (msg.type !== 'decode') return;

    const t0 = performance.now();
    let out;
    let width;
    let height;
    if (msg.options.engine === 'native' && msg.bitmap) {
      width = msg.bitmap.width;
      height = msg.bitmap.height;
      out = await decodeNative(msg.bitmap);
      msg.bitmap.close();
      out.readMs = 0;
    } else {
      await loadZxing();
      const imageData = frameToImageData(msg);
      width = imageData.width;
      height = imageData.height;
      const tRead = performance.now();
      out = await decodeZxing(imageData, msg.options);
      out.readMs = tRead - t0;
    }
    self.postMessage({ type: 'result', id: msg.id, width, height, ...out, totalMs: performance.now() - t0 });
  } catch (err) {
    const message = String((err && err.message) || err);
    self.postMessage(msg.type === 'init' ? { type: 'init-error', message } : { type: 'error', id: msg.id, message });
  }
};
