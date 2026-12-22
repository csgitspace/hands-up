// Teacher sign-in. Google Identity Services gives an ID token; the API's signIn checks it (domain,
// staff list) and returns a Hands Up teacher token good for 6 hours. The token is kept in
// localStorage so the control screen can open in a new tab without signing in again.

import { call, ApiError } from './api.js';
import { GOOGLE_CLIENT_ID, ALLOWED_DOMAIN, IS_LOCAL } from './config.js';

const KEY = 'handsup.teacher';

export function currentTeacher() {
  try {
    const t = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (t && t.expiresAt > Date.now() + 60000) return t;
  } catch { /* storage blocked */ }
  return null;
}

function remember(t) {
  try { localStorage.setItem(KEY, JSON.stringify(t)); } catch { /* storage blocked: this tab only */ }
}

export function forgetTeacher() {
  try { localStorage.removeItem(KEY); } catch { /* nothing stored */ }
}

async function exchange(idToken) {
  const r = await call('signIn', { idToken });
  const t = { token: r.teacherToken, email: r.email, name: r.name, role: r.role, expiresAt: r.expiresAt };
  remember(t);
  return t;
}

let gis = null;
function loadGoogle() {
  gis ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Could not load Google sign-in. Check the network connection.'));
    document.head.append(s);
  });
  return gis;
}

/**
 * Show sign-in controls in `el` and resolve with the teacher once signed in.
 * On localhost (the fake dev backend) it offers test accounts instead of Google.
 */
export function renderSignIn(el, { onError } = {}) {
  return new Promise((resolve) => {
    const attempt = (idToken) => exchange(idToken).then(resolve, (err) => onError && onError(err));
    el.innerHTML = '';
    if (IS_LOCAL) {
      for (const email of ['teacher@example.org', 'other@example.org', 'admin@example.org']) {
        const b = document.createElement('button');
        b.className = 'btn secondary';
        b.type = 'button';
        b.textContent = `Test sign-in: ${email}`;
        b.onclick = () => attempt(`test:${email}`);
        el.append(b);
      }
      return;
    }
    if (!GOOGLE_CLIENT_ID) {
      el.innerHTML = '<p class="callout warn">Google sign-in is not set up yet. (The Google client ID is missing from the site configuration.)</p>';
      return;
    }
    loadGoogle().then(() => {
      google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        hd: ALLOWED_DOMAIN,
        auto_select: true,
        use_fedcm_for_prompt: true,
        callback: (resp) => attempt(resp.credential),
      });
      google.accounts.id.renderButton(el, { theme: 'filled_blue', size: 'large', shape: 'pill', text: 'signin_with', logo_alignment: 'left' });
      google.accounts.id.prompt();
    }, (err) => onError && onError(err));
  });
}

/** Call a teacher-only API action. Clears the stored sign-in if the server says it expired. */
export async function teacherApi(action, params = {}) {
  const t = currentTeacher();
  if (!t) throw new ApiError('AUTH_EXPIRED', 'Please sign in again.');
  try {
    return await call(action, { ...params, teacherToken: t.token });
  } catch (err) {
    if (err.code === 'AUTH_EXPIRED') forgetTeacher();
    throw err;
  }
}

export function signOut() {
  const t = currentTeacher();
  forgetTeacher();
  if (t) call('signOut', { teacherToken: t.token }).catch(() => { /* token expires anyway */ });
  try { window.google && google.accounts.id.disableAutoSelect(); } catch { /* not loaded */ }
}
