import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

globalThis.location = new URL('https://example.org/hands-up/index.html#/class/C1');
const { scannerUrl, phoneScannerHtml } = await import('../src/app/phone-scanner.js');

test('the phone scanner box points at the scanner next to the app', () => {
  assert.equal(scannerUrl(), 'https://example.org/hands-up/scan.html', 'the #/route is ignored');
  const html = phoneScannerHtml({ email: 'teacher@example.org' });
  assert.match(html, /<svg[^>]+aria-label="QR code that opens the Hands Up scanner"/);
  assert.match(html, /href="mailto:teacher%40example\.org\?subject=Hands%20Up%20scanner&amp;body=[^"]*hands-up%2Fscan\.html/);
  assert.match(html, /href="scan\.html"/, 'Open the scanner, for a teacher already on a phone');
  assert.match(html, /example\.org\/hands-up\/scan\.html/, 'the address is printed for typing');
});

test('the Phone scanner button is in the teacher header and wired up', () => {
  assert.match(fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8'), /id="btnPhone"/);
  assert.match(fs.readFileSync(new URL('../src/app/main.js', import.meta.url), 'utf8'), /btnPhone'\)\.addEventListener\('click', \(\) => openPhoneScanner/);
});
