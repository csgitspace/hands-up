// Plain-language versions of API errors, with what to do next. Used for full-screen errors on the
// control, panel and scanner screens and in the teacher app.

const FRIENDLY = {
  VERSION_MISMATCH: { title: 'Hands Up was updated', message: 'Reload this page to get the new version.', action: 'reload' },
  AUTH_EXPIRED: { title: 'Please sign in again', message: 'Your sign-in has expired.', action: 'signin' },
  SESSION_NOT_FOUND: { title: 'That session is no longer available', message: 'It may have ended or expired. Start a new one from the Hands Up home page.', action: 'home' },
  SESSION_ENDED: { title: 'That session has ended', message: 'Start or join the next one with its code.', action: 'home' },
  NETWORK: { title: "Can't reach Hands Up", message: 'Check the Wi-Fi connection. Hands Up keeps trying in the background.', action: 'retry' },
  TIMEOUT: { title: 'Hands Up is taking too long to answer', message: 'Check the Wi-Fi connection and try again.', action: 'retry' },
  BUSY: { title: 'Hands Up is busy', message: 'Try again in a moment.', action: 'retry' },
  NOT_CONFIGURED: { title: "Hands Up isn't fully set up", message: 'Ask the technology office to finish setup.', action: null },
};

export function friendlyError(err) {
  const known = FRIENDLY[err && err.code];
  if (known) return { ...known };
  return { title: 'Something went wrong', message: (err && err.message) || String(err), action: 'retry' };
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** A full-width error panel with a fitting button. home: where "home" and "sign in" go. */
export function errorPanel(err, { home = 'index.html' } = {}) {
  const f = friendlyError(err);
  const button = {
    reload: '<button class="btn" type="button" onclick="location.reload()">Reload</button>',
    retry: '<button class="btn" type="button" onclick="location.reload()">Try again</button>',
    signin: `<a class="btn" href="${esc(home)}">Sign in</a>`,
    home: `<a class="btn" href="${esc(home)}">Go to Hands Up</a>`,
  }[f.action] || '';
  return `<section class="card error-panel" role="alert"><h2>${esc(f.title)}</h2><p>${esc(f.message)}</p>${button}</section>`;
}
