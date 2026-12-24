// Teacher control screen. The only view with names and per-student answers, so it has a privacy
// mode (blurs names, answers and the correct answer) for when the laptop is mirrored to the panel.

import { currentTeacher } from '../auth.js';
import { esc, toast, openDialog, plural } from '../app/ui.js';
import { SessionSync } from './sync.js';
import { qrSvg, joinUrl } from './qr.js';
import { bindHelp } from '../ui/help.js';
import { errorPanel } from '../ui/errors.js';

const $ = (id) => document.getElementById(id);
const LETTERS = ['A', 'B', 'C', 'D'];
const PRIVACY_KEY = 'handsup.privacy';
const sessionId = new URLSearchParams(location.search).get('s');
const teacher = currentTeacher();
const main = $('main');

let sync = null;
let view = null;
let busy = false;

// ---------- privacy ----------
function setPrivacy(on) {
  document.body.classList.toggle('private', on);
  $('btnPrivacy').textContent = on ? 'Show names' : 'Hide names';
  $('btnPrivacy').setAttribute('aria-pressed', String(on));
  try { sessionStorage.setItem(PRIVACY_KEY, on ? '1' : '0'); } catch { /* per tab */ }
}
function initialPrivacy() {
  try {
    const saved = sessionStorage.getItem(PRIVACY_KEY);
    if (saved !== null) return saved === '1';
  } catch { /* fall through */ }
  // A second screen attached usually means the laptop is mirrored or extended to the panel.
  return window.screen && window.screen.isExtended === true;
}

// ---------- rendering ----------
function stepLabel(v) {
  switch (v.status) {
    case 'lobby': return v.qCount ? 'Start question 1' : 'Start a quick question';
    case 'question_open': return 'Close answers';
    case 'question_closed': return 'Reveal answer';
    case 'revealed': return v.isLast || !v.qCount ? 'End session' : `Next: question ${v.qIndex + 2}`;
    default: return 'Next';
  }
}

function render(v) {
  view = v;
  $('className').textContent = v.className;
  $('setTitle').textContent = v.setTitle || 'Quick questions';
  $('joinCode').textContent = v.joinCode;
  document.title = `Hands Up · ${v.className}`;

  if (v.status === 'ended') {
    main.innerHTML = `<section class="card" style="max-width:720px;margin:24px auto;text-align:center;padding:36px">
      <p class="eyebrow">Session complete</p><h1>Nice work!</h1>
      <p class="lede" style="margin:8px auto 22px">${plural(v.history.length, 'question')} asked. Results are saved.</p>
      <div class="row" style="justify-content:center"><a class="btn" href="index.html#/report/${encodeURIComponent(v.sessionId)}">See the report</a><a class="btn secondary" href="index.html">Back to Hands Up</a></div></section>`;
    return;
  }

  const q = v.question;
  const revealed = v.status === 'revealed';
  const answered = new Set(Object.keys(v.answers).map(Number));
  const missing = v.roster.filter((r) => !answered.has(r.card));
  const statusChip = { lobby: ['Not started', ''], question_open: ['Open: cards up', 'ok'], question_closed: ['Closed', 'warn'], revealed: ['Revealed', ''] }[v.status] || [v.status, ''];
  const maxCount = Math.max(1, ...LETTERS.map((L) => v.counts[L] || 0));
  const letters = q ? LETTERS.filter((L) => q[L] || q.quick) : [];

  const qPanel = v.status === 'lobby'
    ? `<p class="eyebrow">Get ready</p><h2 style="font-size:1.5rem">Connect the scanner and the panel</h2>
       <div class="joinpanel" style="margin:12px 0 6px"><div class="qr">${qrSvg(joinUrl(v.joinCode), { label: 'Scanner join QR' })}</div>
         <div><div class="muted">Point a phone or iPad camera at this to open the scanner and join, or type</div><div class="code">${esc(v.joinCode)}</div>
         <div class="muted" style="margin-top:6px">${v.scanners.length ? `<span class="chip ok">${esc(v.scanners.map((s) => s.label).join(', '))} connected</span>` : 'No scanner connected yet.'}</div></div></div>
       <p class="muted">For the classroom display, click <strong>Open panel view</strong> and drag that window to the panel, or open <strong>present.html</strong> on the panel and enter the code.</p>`
    : `<div class="qtop"><span class="eyebrow" style="margin:0">${q.quick ? 'Quick question' : `Question ${q.index + 1} of ${v.qCount}`}</span><span class="chip ${statusChip[1]}">${statusChip[0]}</span></div>
       <div class="qtext">${esc(q.text || (q.quick ? 'Ask your question out loud. Students answer A, B, C or D.' : ''))}</div>
       ${letters.map((L) => {
         const n = v.counts[L] || 0;
         const isCorrect = q.correct === L;
         return `<div class="opt ${isCorrect ? (revealed ? 'correct' : 'correct correct-hidden') : ''}"><div class="L">${L}</div>
           <div class="track"><div class="fill" style="width:${(n / maxCount) * 100}%"></div><div class="txt">${esc(q[L] || '')}${isCorrect ? '<span class="tick"> ✓</span>' : ''}</div></div>
           <div class="n">${n}</div></div>`;
       }).join('')}
       ${q.quick && !q.correct && v.status !== 'question_open' && !revealed ? `<div class="row" style="margin-top:10px"><span class="muted">Correct answer (optional):</span>
         ${LETTERS.map((L) => `<button class="btn small secondary" data-correct="${L}" type="button">${L}</button>`).join('')}</div>` : ''}`;

  main.innerHTML = `
    <div class="grid2">
      <section class="card">
        ${qPanel}
        <div class="steps">
          <button class="btn step" id="btnStep" type="button">${esc(stepLabel(v))}<span class="kbd">Space</span></button>
          ${v.status === 'question_open' ? '<button class="btn secondary" id="btnRevealNow" type="button">Reveal now</button>' : ''}
          ${v.status === 'question_closed' || v.status === 'revealed' ? '<button class="btn secondary" id="btnReopen" type="button" title="Let more students answer; answers already in are kept">Reopen</button>' : ''}
          <button class="btn secondary" id="btnQuick" type="button">Quick question</button>
        </div>
        ${v.qCount ? `<details style="margin-top:18px" ${v.status === 'lobby' ? '' : ''}><summary>All questions</summary>
          <ul class="list qlist" style="margin-top:8px">${v.questions.map((x) => {
            const h = [...v.history].reverse().find((r) => r.index === x.index && !r.quick);
            const res = h ? `${h.answered} answered${h.correct ? ` · ${h.answered ? Math.round((h.right / h.answered) * 100) : 0}% right` : ''}` : '';
            return `<li class="${q && !q.quick && q.index === x.index ? 'current' : ''}"><span class="qn">${x.index + 1}</span><span class="qt">${esc(x.text)}</span>
              <span class="res">${res}</span><button class="btn small secondary" data-open="${x.index}" type="button">Ask</button></li>`;
          }).join('')}</ul></details>` : ''}
      </section>

      <section class="card">
        <div class="counter" role="status" aria-live="polite"><span class="big">${v.answered}</span><span class="muted">of ${v.total} answered</span></div>
        <div class="tiles">${v.roster.map((r) => {
          const a = v.answers[r.card];
          let cls = a ? 'answered' : '';
          if (a && revealed && q && q.correct) cls = a === q.correct ? 'right' : 'wrong';
          const mark = cls === 'right' ? '✓' : cls === 'wrong' ? '✗' : '';
          const said = a ? `answered ${a}${mark ? (cls === 'right' ? ', correct' : ', incorrect') : ''}` : 'no answer yet';
          return `<div class="tile ${cls}" title="Card ${r.card}" aria-label="Card ${r.card}, ${esc(r.name)}, ${said}"><span class="no">${r.card}</span><span class="nm">${esc(r.name)}</span><span class="ans">${a || '–'}${mark ? `<small aria-hidden="true">${mark}</small>` : ''}</span></div>`;
        }).join('')}</div>
        ${q && missing.length && v.status !== 'lobby' ? `<div class="missing"><strong>Not yet:</strong> <span class="names">${missing.map((r) => `${esc(r.name)} (${r.card})`).join(', ')}</span></div>` : ''}
        <p class="muted" style="font-size:.85rem;margin:14px 0 0">Scanners: ${v.scanners.length ? v.scanners.map((s) => `${esc(s.label)} (seen ${Math.round(s.agoMs / 1000)} s ago)`).join(', ') : 'none yet'}</p>
      </section>
    </div>`;

  $('btnStep').addEventListener('click', step);
  const now = $('btnRevealNow');
  if (now) now.addEventListener('click', () => command('reveal'));
  $('btnQuick').addEventListener('click', () => command('quick'));
  const reopen = $('btnReopen');
  if (reopen) reopen.addEventListener('click', () => command('reopen'));
  main.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => command('open', { index: Number(b.dataset.open) })));
  main.querySelectorAll('[data-correct]').forEach((b) => b.addEventListener('click', () => command('reveal', { correct: b.dataset.correct })));
}

// ---------- commands ----------
async function command(cmd, args) {
  if (busy || !sync) return;
  busy = true;
  try {
    const r = await sync.command(cmd, args);
    if (r.warning) toast(r.warning, 'bad');
    if (r.note === 'last') toast('That was the last question. Ask a quick question or end the session.');
    if (r.note === 'no_questions') toast('This session has no question set. Use Quick question.');
  } catch (err) {
    toast(err.message, 'bad');
  } finally {
    busy = false;
  }
}

function step() {
  if (!view) return;
  if (view.status === 'lobby' && !view.qCount) return command('quick');
  if (view.status === 'revealed' && (view.isLast || !view.qCount)) return endSession();
  return command('next');
}

function endSession() {
  if (!view || view.status === 'ended') return;
  if (!confirm('End this session? Scanners and the panel will be disconnected.')) return;
  command('end');
}

function joinInfo() {
  if (!view) return;
  openDialog(`<h2>Join this session</h2>
    <div class="joinpanel"><div class="qr" style="width:220px;height:220px">${qrSvg(joinUrl(view.joinCode), { label: 'Scanner join QR' })}</div>
      <div><div class="muted">Join code</div><div class="code">${esc(view.joinCode)}</div>
      <p class="muted" style="max-width:300px">Scanner: point a phone or iPad camera at the QR, or open the scanner and type the code.<br>Panel: open <strong>${esc(new URL('present.html', location.href).href)}</strong> and type the code.</p></div></div>
    <div class="dlg-actions"><button class="btn" data-close type="button">Done</button></div>`);
}

function openPanel() {
  if (!view) return;
  window.open(`present.html#s=${encodeURIComponent(sessionId)}&t=${encodeURIComponent(view.presentToken)}`, 'handsup-panel', 'popup,width=1280,height=720');
}

// ---------- start ----------
if (!sessionId) {
  main.innerHTML = errorPanel({ code: 'SESSION_NOT_FOUND' });
} else if (!teacher) {
  main.innerHTML = errorPanel({ code: 'AUTH_EXPIRED' });
} else {
  setPrivacy(initialPrivacy());
  sync = new SessionSync({
    sessionId,
    credentials: { teacherToken: teacher.token },
    intervals: { open: 2000, idle: 4000 },
    onView: render,
    onConnection: (ok) => {
      $('conn').textContent = ok ? '' : 'Reconnecting…';
      $('conn').className = `conn ${ok ? '' : 'bad'}`;
    },
    onFatal: (err) => { main.innerHTML = errorPanel(err); },
  });
  sync.start();
}

$('btnPrivacy').addEventListener('click', () => setPrivacy(!document.body.classList.contains('private')));
$('btnJoinInfo').addEventListener('click', joinInfo);
$('btnPanel').addEventListener('click', openPanel);
$('btnEnd').addEventListener('click', endSession);
bindHelp('control');
document.addEventListener('keydown', (e) => {
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
  if (document.querySelector('dialog[open]')) return;
  if (e.code === 'Space') {
    e.preventDefault();
    if (!e.repeat) step();
  } else if (e.key === 'h' || e.key === 'H') {
    setPrivacy(!document.body.classList.contains('private'));
  } else if (e.key === 'q' || e.key === 'Q') {
    command('quick');
  }
});
// A focused button would also "click" on Space.
document.addEventListener('keyup', (e) => { if (e.code === 'Space' && e.target.tagName === 'BUTTON') e.preventDefault(); });
