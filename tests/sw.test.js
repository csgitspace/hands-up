// The service worker's precache list must match real files, or install fails and the iPad
// scanner can't open offline.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('../', import.meta.url);

test('every precached path exists', () => {
  const src = fs.readFileSync(new URL('sw.js', root), 'utf8');
  const list = src.match(/const PRECACHE = \[([\s\S]*?)\];/)[1].match(/'([^']+)'/g).map((s) => s.slice(1, -1));
  assert.ok(list.length > 10);
  for (const p of list) assert.ok(fs.existsSync(new URL(p, root)), `missing: ${p}`);
});

test('every module the scanner pages import is precached', () => {
  const src = fs.readFileSync(new URL('sw.js', root), 'utf8');
  const seen = new Set();
  const walk = (rel) => {
    if (seen.has(rel)) return;
    seen.add(rel);
    const code = fs.readFileSync(new URL(rel, root), 'utf8');
    for (const m of code.matchAll(/(?:import[^'"]*from\s*|new URL\()\s*'(\.{1,2}\/[^']+)'/g)) {
      const next = new URL(m[1], new URL(rel, root)).href.slice(root.href.length);
      if (/\.(m?js)$/.test(next)) walk(next);
      else seen.add(next);
    }
  };
  walk('src/spike/sweep.js');
  walk('src/live/scan.js');
  for (const p of seen) assert.ok(src.includes(`'${p}'`), `not precached: ${p}`);
});
