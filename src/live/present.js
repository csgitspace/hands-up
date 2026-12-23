// Classroom panel view. Anonymous by design: it gets counts, never names or card numbers, and the
// correct answer only after the teacher reveals it (enforced by the server's present view).

import { call } from '../api.js';
import { SessionSync } from './sync.js';
import { qrSvg, joinUrl } from './qr.js';
import { friendlyError } from '../ui/errors.js';

const $ = (id) => document.getElementById(id);
const stage = $('stage');
const LETTERS = ['A', 'B', 'C', 'D'];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let sync = null;
let online = true;
let lastKey = '';

function fit() {
  const scale = Math.min(window.innerWidth / 1600, window.innerHeight / 900);
  stage.style.transform = `translate(-50%, -50%) scale(${scale})`;
}

function header(v) {
  return `<div class="bar-top"><img src="assets/roy-hart-logo.png" alt=""><span class="brand">Hands Up</span><span class="meta">${esc(v.className || '')}</span></div>`;
}

/** Shrink long question text so it always fits the stage. */
function qSize(text, hasChoices) {
  const n = (text || '').length;
  const base = hasChoices ? 64 : 76;
  if (n < 60) return base;
  if (n < 120) return base - 10;
  if (n < 200) return base - 20;
  return base - 28;
}

function label(v) {
  return v.quick ? 'Quick question' : `Question ${v.qIndex + 1} of ${v.qCount}`;
}

function render(v) {
  const conn = online ? '' : '<div class="conn">Reconnecting…</div>';
  if (v.status === 'lobby') {
    stage.innerHTML = `${header(v)}<div class="center">
      <h1>Get your cards ready</h1>
      <p>The first question is coming up.</p>
      <div class="joinbox"><div><p class="joinhint">Scanner join code</p><div class="joincode">${esc(v.joinCode)}</div></div>
        <div class="joinqr">${qrSvg(joinUrl(v.joinCode), { label: 'Join code QR' })}</div></div>
    </div>${conn}`;
    return;
  }
  if (v.status === 'ended') {
    stage.innerHTML = `${header(v)}<div class="center"><h1>That's a wrap!</h1><p>Thanks, everyone. Cards down.</p></div>`;
    return;
  }
  const q = v.question || {};
  const letters = LETTERS.filter((L) => q[L] || v.quick);
  const usedLetters = letters.length ? letters : LETTERS;
  const pct = v.total ? Math.round((v.answered / v.total) * 100) : 0;

  if (v.status === 'revealed') {
    const key = `${v.qIndex}:${v.quick}:${q.text}`;
    const max = Math.max(1, ...usedLetters.map((L) => v.counts[L]));
    stage.innerHTML = `${header(v)}<div class="body">
      <div class="qnum">${esc(label(v))}<span class="tag">Results</span></div>
      <div class="qtext" style="font-size:${Math.min(56, qSize(q.text, true) - 8)}px">${esc(q.text || (v.quick ? 'Quick question' : ''))}</div>
      <div class="bars">${usedLetters.map((L) => {
        const n = v.counts[L] || 0;
        const share = v.answered ? Math.round((n / v.answered) * 100) : 0;
        const cls = v.correct ? (v.correct === L ? 'correct' : 'dim') : '';
        return `<div class="bar-row ${cls}"><div class="letter">${L}</div>
          <div class="track"><div class="fill" data-w="${(n / max) * 100}"></div><div class="label">${esc(q[L] || '')}</div></div>
          <div class="stat">${n}<small>${share}%</small></div></div>`;
      }).join('')}</div>
      <div class="count" style="margin-top:auto"><span class="of">${v.answered} of ${v.total} answered${v.correct ? ` · ${v.answered ? Math.round(((v.counts[v.correct] || 0) / v.answered) * 100) : 0}% correct` : ''}</span></div>
    </div>${conn}`;
    // Animate bars from zero the first time this result is shown.
    const animate = key !== lastKey;
    lastKey = key;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      stage.querySelectorAll('.fill').forEach((f) => { f.style.transition = animate ? '' : 'none'; f.style.width = `${f.dataset.w}%`; });
    }));
    return;
  }

  lastKey = '';
  const hasChoices = LETTERS.some((L) => q[L]);
  stage.innerHTML = `${header(v)}<div class="body">
    <div class="qnum">${esc(label(v))}${v.status === 'question_closed' ? '<span class="tag locked">Answers locked</span>' : '<span class="tag">Cards up!</span>'}</div>
    <div class="qtext" style="font-size:${qSize(q.text, hasChoices)}px">${esc(q.text || 'Hold up your card for A, B, C or D.')}</div>
    ${hasChoices ? `<div class="choices">${LETTERS.filter((L) => q[L]).map((L) => `<div class="choice"><span class="letter">${L}</span><span>${esc(q[L])}</span></div>`).join('')}</div>` : ''}
    <div class="count"><span class="num">${v.answered}</span><span class="of">of ${v.total} answered</span><div class="meter"><div style="width:${pct}%"></div></div></div>
  </div>${conn}`;
}

function start(sessionId, deviceToken) {
  $('joinForm').classList.add('hidden');
  stage.innerHTML = `<div class="center"><p>Connecting…</p></div>`;
  sync = new SessionSync({
    sessionId,
    credentials: { deviceToken },
    onView: render,
    onConnection: (ok) => { online = ok; if (sync && sync.view) render(sync.view); },
    onFatal: (err) => {
      const f = friendlyError(err);
      if (err.code !== 'VERSION_MISMATCH') { showJoin(`${f.title}. ${f.message}`); return; }
      // Keep the session in the address bar: reloading picks up the new version and carries on.
      stage.innerHTML = `<div class="center"><h1>${f.title}</h1><p>${f.message}</p><p><button class="btn" type="button" style="font-size:32px;min-height:80px;padding:0 48px" onclick="location.reload()">Reload</button></p></div>`;
    },
  });
  sync.start();
}

function showJoin(message) {
  if (sync) sync.stop();
  history.replaceState(null, '', location.pathname);
  $('joinForm').classList.remove('hidden');
  const e = $('joinError');
  e.textContent = message || '';
  e.classList.toggle('hidden', !message);
  $('inCode').focus();
}

$('joinForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const r = await call('join', { code: $('inCode').value, role: 'present' });
    history.replaceState(null, '', `#s=${encodeURIComponent(r.sessionId)}&t=${encodeURIComponent(r.deviceToken)}`);
    start(r.sessionId, r.deviceToken);
  } catch (err) {
    showJoin(err.message);
  }
});
$('inCode').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); });

// Hide the mouse pointer when it is idle, so it never sits on top of the question.
let idleTimer = 0;
document.addEventListener('mousemove', () => {
  document.body.classList.remove('idle-cursor');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => document.body.classList.add('idle-cursor'), 2500);
});
window.addEventListener('resize', fit);
fit();

const hash = new URLSearchParams(location.hash.slice(1));
if (hash.get('s') && hash.get('t')) start(hash.get('s'), hash.get('t'));
else showJoin('');
