// Service worker: network-first, so the newest code always wins when online, with a cache
// fallback so the iPad scanner still opens if school Wi-Fi drops. Only same-origin GETs are
// handled; API calls to Apps Script are never cached.

const CACHE = 'hands-up-v4';

// Everything the scanners need to start offline. tests/sw.test.js checks these paths exist and
// that every module the scanner pages import is listed.
const PRECACHE = [
  'scan.html',
  'app.webmanifest',
  'src/live/scan.js',
  'src/live/sync.js',
  'src/live/qr.js',
  'src/ui/help.js',
  'src/ui/errors.js',
  'src/api.js',
  'src/config.js',
  'vendor/qrcode-generator/qrcode.mjs',
  'spike/sweep.html',
  'spike/sweep.webmanifest',
  'spike/device.html',
  'src/ui/base.css',
  'src/device-info.js',
  'src/spike/sweep.js',
  'src/scan/engine.js',
  'src/scan/decoder-worker.js',
  'src/scan/camera.js',
  'src/scan/orientation.js',
  'src/scan/stability.js',
  'src/scan/payload.js',
  'src/scan/trial-stats.js',
  'src/scan/overlay.js',
  'src/scan/feedback.js',
  'src/scan/zxing-result.js',
  'vendor/zxing-wasm/share.js',
  'vendor/zxing-wasm/reader/index.js',
  'vendor/zxing-wasm/reader/zxing_reader.wasm',
  'assets/roy-hart-logo.png',
  'assets/icon-180.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || Response.error())),
  );
});
