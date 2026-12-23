import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, toCsv, fileSlug } from '../src/app/csv.js';

test('CSV cells are quoted when needed and never start a spreadsheet formula', () => {
  assert.equal(csvCell('plain'), 'plain');
  assert.equal(csvCell('a, b'), '"a, b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('line\nbreak'), '"line\nbreak"');
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvCell('+1'), "'+1");
  assert.equal(csvCell('@cmd'), "'@cmd");
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(72.5), '72.5');
  assert.equal(toCsv([['a', 'b'], [1, 'x,y']]), 'a,b\r\n1,"x,y"');
});

test('file names', () => {
  assert.equal(fileSlug('Biology · Period 3', '2026-12-22'), 'biology-period-3-2026-12-22');
});
