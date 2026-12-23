import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { HELP_TOPICS } from '../src/ui/help.js';
import { friendlyError, errorPanel } from '../src/ui/errors.js';

const root = new URL('../', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), 'utf8');

test('every help button and help call points at a topic that exists', () => {
  const files = ['index.html', 'control.html', 'scan.html', 'cards.html', 'src/app/main.js', 'src/live/control.js', 'src/live/scan.js', 'src/app/cards-page.js'];
  const used = new Set();
  for (const f of files) {
    const src = read(f);
    for (const m of src.matchAll(/data-help="([a-z]+)"/g)) used.add(m[1]);
    for (const m of src.matchAll(/(?:openHelp|bindHelp)\('([a-z]+)'\)/g)) used.add(m[1]);
    for (const m of src.matchAll(/\b(class|set|report|admin): '([a-z]+)'/g)) used.add(m[2]); // main.js route -> topic map
  }
  assert.ok(used.size >= 6);
  for (const t of used) assert.ok(HELP_TOPICS.includes(t), `no help topic "${t}"`);
  for (const t of ['home', 'class', 'set', 'report', 'admin', 'control', 'scanner', 'cards']) assert.ok(HELP_TOPICS.includes(t), t);
});

test('every screen with a header has a Help button', () => {
  for (const f of ['index.html', 'control.html', 'scan.html', 'cards.html']) assert.match(read(f), /data-help/, f);
});

test('API errors become plain language with a next step', () => {
  assert.deepEqual(friendlyError({ code: 'VERSION_MISMATCH', message: 'x' }).action, 'reload');
  assert.deepEqual(friendlyError({ code: 'AUTH_EXPIRED' }).action, 'signin');
  assert.equal(friendlyError({ code: 'NETWORK' }).title, "Can't reach Hands Up");
  assert.deepEqual(friendlyError({ code: 'FORBIDDEN', message: 'Only admins.' }), { title: 'Something went wrong', message: 'Only admins.', action: 'retry' });
  const html = errorPanel({ code: 'SESSION_ENDED' }, { home: '#/' });
  assert.match(html, /role="alert"/);
  assert.match(html, /href="#\/"/);
  assert.ok(!errorPanel({ message: '<img src=x onerror=alert(1)>' }).includes('<img'), 'messages are escaped');
});
