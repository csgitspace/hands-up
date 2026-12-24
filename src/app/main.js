// Teacher app: sign-in gate and a small hash router (#/, #/class/<id>, #/set/<id|new>, #/report/<id>, #/admin).

import { currentTeacher, renderSignIn, signOut } from '../auth.js';
import { renderHome } from './home.js';
import { renderClass } from './class-view.js';
import { renderSet } from './set-view.js';
import { renderReport } from './report-view.js';
import { renderAdmin } from './admin-view.js';
import { bindHelp } from '../ui/help.js';
import { errorPanel } from '../ui/errors.js';
import { openPhoneScanner } from './phone-scanner.js';

const view = document.getElementById('view');
let helpTopic = 'home';

function showWho(t) {
  document.getElementById('who').classList.toggle('hidden', !t);
  document.getElementById('btnPhone').classList.toggle('hidden', !t);
  document.getElementById('adminLink').classList.toggle('hidden', !(t && t.role === 'admin'));
  document.getElementById('whoName').textContent = t ? t.name || t.email : '';
}

function signInScreen() {
  view.innerHTML = `
    <section class="card" style="max-width:720px;margin:24px auto;padding:32px">
      <p class="eyebrow">Hands Up by Roy-Hart</p>
      <h1>Quick checks for understanding. No student devices.</h1>
      <p class="lede">Students hold up a printed card turned so their answer is on top, and an iPad reads the whole room.
        Sign in with your Roy-Hart Google account to get started.</p>
      <div class="row" id="signin"></div>
      <p class="callout bad hidden" id="signinError"></p>
    </section>`;
  renderSignIn(document.getElementById('signin'), {
    onError: (err) => {
      const e = document.getElementById('signinError');
      e.textContent = err.message;
      e.classList.remove('hidden');
    },
  }).then(route);
}

async function route() {
  window.onbeforeunload = null; // editors set their own unsaved-changes guard
  const t = currentTeacher();
  showWho(t);
  if (!t) {
    signInScreen();
    return;
  }
  const [page, id] = location.hash.replace(/^#\/?/, '').split('/');
  helpTopic = { class: 'class', set: 'set', report: 'report', admin: 'admin' }[page] || 'home';
  window.scrollTo(0, 0);
  try {
    if (page === 'class' && id) await renderClass(view, id);
    else if (page === 'set' && id) await renderSet(view, id);
    else if (page === 'report' && id) await renderReport(view, id);
    else if (page === 'admin') await renderAdmin(view);
    else await renderHome(view, t);
  } catch (err) {
    if (err.code === 'AUTH_EXPIRED') {
      route();
      return;
    }
    view.innerHTML = errorPanel(err, { home: '#/' });
  }
}

document.getElementById('btnSignOut').addEventListener('click', () => {
  signOut();
  location.hash = '#/';
  route();
});
document.getElementById('btnPhone').addEventListener('click', () => openPhoneScanner(currentTeacher()));
window.addEventListener('hashchange', route);
bindHelp(() => helpTopic);
route();
