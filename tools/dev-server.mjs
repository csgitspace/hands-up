// Local development server: serves the site and runs the real Apps Script code (apps-script/*.gs)
// at /api against in-memory fake data, so the whole app can be used without touching district data.
//
//   npm run dev            then open http://localhost:8080
//
// Sign in with the "Test sign-in" buttons. Data resets when the server restarts.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootGas } from './gas/fixtures.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 8080;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.md': 'text/plain; charset=utf-8',
};

export function startDevServer({ port = PORT, quiet = false } = {}) {
  const gas = bootGas();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api' && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        let out;
        try {
          out = gas.ctx.doPost({ postData: { contents: body } }).getContent();
        } catch (err) {
          out = JSON.stringify({ ok: false, code: 'SERVER_ERROR', message: String(err && err.stack) });
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(out);
      });
      return;
    }
    let file = path.join(ROOT, decodeURIComponent(url.pathname));
    if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
    if (url.pathname.endsWith('/')) file = path.join(file, 'index.html');
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); res.end('Not found'); return; }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(buf);
    });
  });
  return new Promise((resolve) => server.listen(port, () => {
    if (!quiet) console.log(`Hands Up dev server: http://localhost:${port}  (fake data; Ctrl+C to stop)`);
    resolve({ server, gas, url: `http://localhost:${port}` });
  }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) startDevServer();
