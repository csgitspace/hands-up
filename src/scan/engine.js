// Main-thread side of scanning: grabs frames from a <video>, hands them to the decoder worker one
// at a time, and paces itself from the measured decode time so a slow PC is not pinned at 100%.

export const DEFAULT_DECODE_OPTIONS = {
  engine: 'zxing', // 'zxing' | 'native' (BarcodeDetector, where the browser has it)
  tryHarder: true,
  tryDownscale: true,
  binarizer: 'LocalAverage',
  maxSymbols: 40,
  tileMode: 'auto', // 'off' | 'auto' (only when fewer than `expected` cards found) | 'always'
  tileCols: 3,
  tileRows: 2,
  tileOverlap: 0.12,
  expected: 30,
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class ScanEngine {
  constructor({ onResult, onError } = {}) {
    this.onResult = onResult || (() => {});
    this.onError = onError || ((e) => console.error(e));
    this.options = { ...DEFAULT_DECODE_OPTIONS };
    this.maxFps = 15;
    this.cpuBudget = 0.7; // fraction of wall time the decoder may be busy
    this.running = false;
    this._gen = 0;
    this.capabilities = { offscreen: false, native: false };
    this._pending = new Map();
    this._nextId = 1;
    this.ready = new Promise((resolve, reject) => { this._resolveReady = resolve; this._rejectReady = reject; });
    this._isReady = false;
    this.worker = new Worker(new URL('./decoder-worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e) => this._onMessage(e.data);
    this.worker.onerror = (e) => {
      // Before iPadOS 15, Safari ignores {type: 'module'} and the worker dies on its first `import`.
      const err = new Error(this._isReady ? (e.message || 'The decoder stopped.') : 'The decoder could not start. This browser may be too old (iPads need iPadOS 15 or newer).');
      if (!this._isReady) this._rejectReady(err);
      this.onError(err);
    };
    this.worker.postMessage({ type: 'init' });
  }

  _onMessage(msg) {
    if (msg.type === 'ready') {
      this._isReady = true;
      this.capabilities = { offscreen: msg.offscreen, native: msg.native };
      this._resolveReady(this.capabilities);
      return;
    }
    if (msg.type === 'init-error') {
      const err = new Error('The decoder could not load: ' + msg.message);
      this._rejectReady(err);
      this.onError(err);
      return;
    }
    const p = this._pending.get(msg.id);
    if (!p) return;
    this._pending.delete(msg.id);
    if (msg.type === 'error') p.reject(new Error(msg.message));
    else p.resolve(msg);
  }

  /** Decode one image source (video, ImageBitmap, image element). Resolves with the worker's result. */
  async decodeSource(source) {
    await this.ready;
    const id = this._nextId++;
    const options = { ...this.options };
    if (options.engine === 'native' && !this.capabilities.native) options.engine = 'zxing';
    const done = new Promise((resolve, reject) => this._pending.set(id, { resolve, reject }));
    const tCapture = performance.now();
    if (this.capabilities.offscreen || options.engine === 'native') {
      const bitmap = await createImageBitmap(source);
      const captureMs = performance.now() - tCapture;
      this.worker.postMessage({ type: 'decode', id, bitmap, options }, [bitmap]);
      return { ...(await done), captureMs, frameTime: tCapture };
    }
    // No OffscreenCanvas in workers (older Safari): read pixels here and transfer them.
    const w = source.videoWidth || source.naturalWidth || source.width;
    const h = source.videoHeight || source.naturalHeight || source.height;
    this._canvas ||= document.createElement('canvas');
    if (this._canvas.width !== w || this._canvas.height !== h) {
      this._canvas.width = w;
      this._canvas.height = h;
      this._ctx = this._canvas.getContext('2d', { willReadFrequently: true });
    }
    this._ctx.drawImage(source, 0, 0, w, h);
    const imageData = this._ctx.getImageData(0, 0, w, h);
    const captureMs = performance.now() - tCapture;
    this.worker.postMessage({ type: 'decode', id, imageData, options }, [imageData.data.buffer]);
    return { ...(await done), captureMs, frameTime: tCapture };
  }

  async start(video) {
    // A generation number, so a stop() + start() while a decode is in flight cannot leave two loops running.
    const gen = ++this._gen;
    this.running = true;
    try { await this.ready; } catch { this.running = false; return; } // already reported via onError
    let failures = 0;
    while (gen === this._gen) {
      if (video.readyState < 2 || !video.videoWidth) {
        await sleep(100);
        continue;
      }
      const t0 = performance.now();
      try {
        const res = await this.decodeSource(video);
        failures = 0;
        res.wallMs = performance.now() - t0;
        if (gen === this._gen) this.onResult(res);
      } catch (err) {
        this.onError(err);
        await sleep(Math.min(5000, 250 * 2 ** failures++));
      }
      const busy = performance.now() - t0;
      const idle = Math.max(1000 / this.maxFps - busy, busy * (1 / this.cpuBudget - 1), 0);
      await sleep(idle);
    }
  }

  stop() {
    this._gen++;
    this.running = false;
  }
}
