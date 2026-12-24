// "Use your phone as the scanner": a QR code that opens the Hands Up scanner on a phone, with a
// copy-link and email-to-myself fallback. A box on the home screen; a dialog from the header elsewhere.

import { qrSvg } from '../live/qr.js';
import { esc, openDialog, toast } from './ui.js';

/** The scanner's address, next to this page (works on Pages and on the local dev server). */
export const scannerUrl = () => new URL('scan.html', location.href).href;

export const PHONE_ICON = '<svg class="icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">'
  + '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/></svg>';

export function phoneScannerHtml(teacher) {
  const url = scannerUrl();
  const body = `Open this on your phone or iPad to use it as the Hands Up scanner:\n${url}\n\nThen Share > Add to Home Screen, so it opens like an app.`;
  const mail = `mailto:${encodeURIComponent((teacher && teacher.email) || '')}?subject=${encodeURIComponent('Hands Up scanner')}&body=${encodeURIComponent(body)}`;
  return `
    <p class="eyebrow">${PHONE_ICON} Scanner</p>
    <h2>Use your phone as the scanner</h2>
    <div class="phone-body">
      <div class="phone-qr">${qrSvg(url, { label: 'QR code that opens the Hands Up scanner' })}</div>
      <div class="phone-text">
        <ol class="phone-steps">
          <li>Point your phone's camera at this code and tap the link.</li>
          <li>Tap Share, then <strong>Add to Home Screen</strong>, so it opens like an app.</li>
          <li>In class, start a session and scan its join code, or type the 4 letters.</li>
        </ol>
        <p class="phone-link mono">${esc(url.replace(/^https?:\/\//, ''))}</p>
        <div class="row phone-actions">
          <button class="btn small secondary" type="button" data-copy-scanner>Copy link</button>
          <a class="btn small secondary" href="${esc(mail)}">Email me the link</a>
        </div>
      </div>
    </div>
    <p class="phone-here">On your phone or iPad right now? <a class="btn small" href="scan.html">Open the scanner</a></p>`;
}

export function bindPhoneScanner(root) {
  root.querySelectorAll('[data-copy-scanner]').forEach((b) => b.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(scannerUrl());
      toast('Scanner link copied.', 'ok');
    } catch {
      toast(`Scanner link: ${scannerUrl()}`);
    }
  }));
}

export function openPhoneScanner(teacher) {
  const d = openDialog(`<div class="phone-scanner">${phoneScannerHtml(teacher)}</div>
    <div class="dlg-actions"><button class="btn" data-close type="button">Done</button></div>`);
  bindPhoneScanner(d);
}
