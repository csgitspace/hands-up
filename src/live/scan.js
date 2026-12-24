// Session scanner (a dedicated iPad, a phone, or a fixed camera). Joins a session by code, or by
// spotting the join QR on the teacher's screen, then sweeps: each card's stable answer is queued
// and sent in small batches. It is also a remote (Reveal / Close / Next). Scanners never receive
// student names or the correct answer.

import { call } from '../api.js';
import { ScanEngine } from '../scan/engine.js';
import { openCamera } from '../scan/camera.js';
import { analyzeQuad, answerFor, modulesForVersion } from '../scan/orientation.js';
import { StabilityTracker } from '../scan/stability.js';
import { parseCardPayload } from '../scan/payload.js';
import { frameToCanvas, drawCard, COLORS } from '../scan/overlay.js';
import { unlockAudio, beep, flash, keepAwake, cameraErrorMessage } from '../scan/feedback.js';
import { SessionSync } from './sync.js';
import { joinCodeFrom } from './qr.js';
import { openHelp, bindHelp } from '../ui/help.js';
import { friendlyError } from '../ui/errors.js';

const $ = (id) => document.getElementById(id);
const JOIN_KEY = 'handsup.scan.session';
const QUEUE_KEY = 'handsup.scan.queue';
const HELP_SEEN_KEY = 'handsup.scan.helpSeen';
const FLUSH_MS = 800;
const HEARTBEAT_MS = 10000;
const NOTICE_MS = 8000;
const FATAL = new Set(['FORBIDDEN', 'SESSION_NOT_FOUND', 'SESSION_ENDED', 'VERSION_MISMATCH']);

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } },
  set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* this tab only */ } },
};

const video = $('video');
const overlay = $('overlay');
const octx = overlay.getContext('2d');

let joined = store.get(JOIN_KEY); // {sessionId, deviceToken, className}
let sync = null;
let view = null;
let qKey = '';
let stream = null;
let mode = 'idle'; // idle | join (looking for a join QR) | live
let lastFrame = null;
let frameLog = [];
let online = true;
let notice = null; // {text, until} shown on the status line
const tracker = new StabilityTracker({ minReads: 2, minMs: 150 });
const mine = new Map(); // card -> letter this scanner accepted for the current question
const queue = new Map(); // card -> {card, answer, t} waiting to be sent
let sending = false;
let lastSentAt = 0; // 0: check in as soon as we go live

const deviceId = (() => {
  let id = store.get('handsup.deviceId');
  if (!id) { id = `d${Math.random().toString(36).slice(2, 10)}`; store.set('handsup.deviceId', id); }
  return id;
})();
const deviceLabel = /iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 ? 'iPad'
  : /iPhone/.test(navigator.userAgent) ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android phone' : 'Camera';

const engine = new ScanEngine({ onResult, onError: (err) => setStatus(err.message) });
engine.maxFps = 15;
engine.cpuBudget = 0.9;
engine.options.tileMode = 'off';

// ---------- camera ----------
async function startCamera() {
  if (stream) return true;
  try {
    stream = await openCamera({ resolution: '1080p' });
    stream.getVideoTracks()[0].addEventListener('ended', () => { stream = null; });
    video.srcObject = stream;
    await video.play();
    keepAwake();
    engine.start(video);
    return true;
  } catch (err) {
    stopCamera();
    showJoin(cameraErrorMessage(err));
    return false;
  }
}

function stopCamera() {
  engine.stop();
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
}

// ---------- joining ----------
function showJoin(message = '', { reload = false } = {}) {
  mode = 'idle';
  if (sync) sync.stop();
  sync = null;
  view = null;
  stopCamera();
  lastFrame = null;
  drawOverlay();
  $('hudTop').classList.add('hidden');
  $('hudBottom').classList.add('hidden');
  $('joinMode').classList.add('hidden');
  $('joinScreen').classList.remove('hidden');
  $('joinError').textContent = message;
  $('btnReload').classList.toggle('hidden', !reload);
}

async function join(code) {
  $('joinError').textContent = '';
  try {
    const r = await call('join', { code, role: 'scan' });
    joined = { sessionId: r.sessionId, deviceToken: r.deviceToken, className: r.className };
    store.set(JOIN_KEY, joined);
    goLive();
  } catch (err) {
    showJoin(err.message);
  }
}

async function lookForJoinCode() {
  unlockAudio();
  mode = 'join';
  $('joinScreen').classList.add('hidden');
  $('joinMode').classList.remove('hidden');
  await startCamera();
}

async function goLive() {
  mode = 'live';
  lastSentAt = 0; // check in right away so the teacher sees this scanner
  $('joinScreen').classList.add('hidden');
  $('joinMode').classList.add('hidden');
  $('hudTop').classList.remove('hidden');
  $('hudBottom').classList.remove('hidden');
  resetQuestion('');
  if (sync) sync.stop();
  sync = new SessionSync({
    sessionId: joined.sessionId,
    credentials: { deviceToken: joined.deviceToken },
    onView,
    onConnection: (ok) => { online = ok; renderStatus(); if (ok) flush(); },
    onFatal: fatal,
  });
  sync.start();
  if (!store.get(HELP_SEEN_KEY)) {
    store.set(HELP_SEEN_KEY, 1);
    openHelp('scanner'); // first time on this device: how to sweep
  }
  await startCamera();
}

function leave(message, opts) {
  store.set(JOIN_KEY, null);
  store.set(QUEUE_KEY, null);
  joined = null;
  queue.clear();
  showJoin(message, opts);
}

/** The session or this device's access is gone (or the app was updated): back to the join screen. */
function fatal(err) {
  const f = friendlyError(err);
  if (err.code === 'VERSION_MISMATCH') showJoin(`${f.title}. ${f.message}`, { reload: true }); // keep the session for after the reload
  else leave(err.code === 'SESSION_ENDED' || err.code === 'SESSION_NOT_FOUND' ? `${f.title}. ${f.message}` : err.message);
}

// ---------- session state ----------
function resetQuestion(key) {
  qKey = key;
  tracker.reset();
  mine.clear();
  queue.clear();
}

/** Keep unsent answers on the iPad, so a reload or a dead battery mid-question doesn't lose them. */
function saveQueue() {
  store.set(QUEUE_KEY, joined && queue.size ? { sessionId: joined.sessionId, qKey, items: [...queue.values()] } : null);
}

function onView(v) {
  if (v.status === 'ended') {
    leave('The session has ended. Join the next one with its code.');
    return;
  }
  if (v.qKey !== qKey) {
    const saved = store.get(QUEUE_KEY);
    resetQuestion(v.qKey);
    if (saved && joined && saved.sessionId === joined.sessionId && saved.qKey === v.qKey) {
      for (const item of saved.items) {
        queue.set(item.card, item);
        mine.set(item.card, item.answer);
      }
    }
    saveQueue();
  }
  view = v;
  render();
}

const accepting = () => view && (view.status === 'question_open' || view.status === 'question_closed');

function render() {
  if (!view) return;
  const v = view;
  $('qLabel').textContent = v.quick ? 'Quick question' : v.qIndex >= 0 ? `Question ${v.qIndex + 1} of ${v.qCount}` : (joined && joined.className) || 'Waiting to start';
  const pill = $('statusPill');
  const status = { lobby: ['Lobby', ''], question_open: ['Open', 'open'], question_closed: ['Closed', 'closed'], revealed: ['Revealed', 'revealed'] }[v.status] || [v.status, ''];
  pill.textContent = online ? status[0] : 'Reconnecting…';
  pill.className = `pill ${online ? status[1] : 'offline'}`;
  $('qText').textContent = v.questionText || (v.status === 'lobby' ? 'Waiting for the teacher to start the first question.' : '');

  const answered = new Set(v.answeredCards);
  for (const c of mine.keys()) answered.add(c);
  $('answered').textContent = String([...answered].filter((c) => v.cards.includes(c)).length);
  $('total').textContent = String(v.total);

  const step = $('btnStep');
  const labels = {
    lobby: v.qCount ? 'Start Q1' : 'No questions',
    question_open: 'Close',
    question_closed: 'Reveal',
    revealed: v.isLast ? 'Last one done' : `Next: Q${v.qIndex + 2}`,
  };
  step.textContent = labels[v.status] || 'Next';
  step.disabled = (v.status === 'lobby' && !v.qCount) || (v.status === 'revealed' && v.isLast);
  $('btnReveal').classList.toggle('hidden', v.status !== 'question_open');
  $('btnReopen').classList.toggle('hidden', v.status !== 'question_closed' && v.status !== 'revealed');

  const chips = $('chips');
  if (chips.dataset.cards !== v.cards.join(',')) {
    chips.dataset.cards = v.cards.join(',');
    chips.innerHTML = v.cards.map((c) => `<div class="chip-n" id="chip${c}">${c}<small></small></div>`).join('');
  }
  for (const c of v.cards) {
    const el = $(`chip${c}`);
    const got = answered.has(c);
    el.classList.toggle('got', got);
    el.querySelector('small').textContent = got ? mine.get(c) || '✓' : '';
  }
  // Phones show this one line instead of the grid: the cards still to find.
  const missing = v.cards.filter((c) => !answered.has(c));
  $('sumText').innerHTML = v.status === 'lobby' ? `${v.cards.length} card${v.cards.length === 1 ? '' : 's'} in this class`
    : missing.length ? `<strong>${missing.length} not read:</strong> ${missing.join(', ')}`
      : `<strong>All ${v.cards.length} cards read</strong>`;
  renderStatus();
}

function renderStatus() {
  const s = stream && stream.getVideoTracks()[0] ? stream.getVideoTracks()[0].getSettings() : {};
  const span = frameLog.length > 1 ? (frameLog[frameLog.length - 1] - frameLog[0]) / 1000 : 0;
  const fps = span > 0 ? (frameLog.length - 1) / span : 0;
  $('status').innerHTML = [
    `<span><span class="tech">${deviceLabel} · ${s.width || '–'}×${s.height || '–'} · ${fps.toFixed(0)} fps · </span>${lastFrame ? lastFrame.dets.length : 0} in view</span>`,
    `<span>${online ? '● Connected' : '○ Reconnecting… answers are kept and sent when the connection is back'}${queue.size ? ` · ${queue.size} to send` : ''}</span>`,
    '<span style="margin-left:auto"><button class="btn small secondary" id="btnLeave" type="button">Leave session</button></span>',
  ].join('');
  $('btnLeave').onclick = () => { if (confirm('Leave this session?')) leave(''); };
  if (notice && notice.until > Date.now()) {
    const n = document.createElement('span');
    n.className = 'notice';
    n.textContent = notice.text;
    $('status').prepend(n);
  }
  if (view) {
    const pill = $('statusPill');
    if (!online) { pill.textContent = 'Reconnecting…'; pill.className = 'pill offline'; }
  }
}

/** A message for the status line. It stays for NOTICE_MS (the status line redraws every second). */
function setStatus(message) {
  notice = { text: message, until: Date.now() + NOTICE_MS };
  renderStatus();
}

// ---------- scanning ----------
function onResult(res) {
  frameLog.push(performance.now());
  if (frameLog.length > 20) frameLog.shift();

  if (mode === 'join') {
    for (const r of res.results) {
      const code = joinCodeFrom(r.text);
      if (code) {
        mode = 'idle';
        beep(880);
        join(code);
        return;
      }
    }
    return;
  }
  if (mode !== 'live' || !view) return;

  const onClass = new Set(view.cards);
  const dets = [];
  for (const r of res.results) {
    const parsed = parseCardPayload(r.text);
    if (!parsed) continue;
    const card = parsed.number;
    const a = analyzeQuad(r.position, modulesForVersion(r.version));
    const answer = answerFor(a);
    dets.push({ card, answer, a, r, inClass: onClass.has(card) });
    const change = tracker.observe(card, answer, res.frameTime);
    if (change && accepting() && onClass.has(card)) {
      const isNew = !mine.has(card) && !view.answeredCards.includes(card);
      mine.set(card, change.answer);
      queue.set(card, { card, answer: change.answer, t: Date.now() - (performance.now() - res.frameTime) });
      saveQueue();
      if (isNew) {
        beep();
        flash($('flash'));
      }
      render();
    }
  }
  lastFrame = { ...res, dets };
  drawOverlay();
}

function drawOverlay() {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(overlay.clientWidth * dpr);
  const h = Math.round(overlay.clientHeight * dpr);
  if (overlay.width !== w || overlay.height !== h) { overlay.width = w; overlay.height = h; }
  octx.clearRect(0, 0, w, h);
  const f = lastFrame;
  if (!f || !f.width || mode !== 'live') return;
  const { map, scale } = frameToCanvas(f.width, f.height, w, h, { fit: 'cover' });
  for (const d of f.dets) {
    const s = tracker.get(d.card);
    let color = COLORS.pending;
    if (!d.inClass) color = '#a99fbb';
    else if (d.answer == null) color = COLORS.bad;
    else if (s && s.accepted === d.answer) color = COLORS.ok;
    const p = d.r.position;
    drawCard(octx, [p.topLeft, p.topRight, p.bottomRight, p.bottomLeft].map(map), map(d.a.center), d.inClass ? `#${d.card} ${d.answer ?? '?'}` : `#${d.card} not in class`, {
      color,
      lineWidth: Math.max(2, 3 * dpr),
      fontSize: Math.max(15 * dpr, Math.min(44 * dpr, d.a.side * scale * 0.3)),
    });
  }
}

/** Send queued answers. With nothing queued, check in every HEARTBEAT_MS so the teacher sees this scanner is connected. */
async function flush() {
  const heartbeatDue = Date.now() - lastSentAt > HEARTBEAT_MS;
  if (sending || !joined || mode !== 'live' || (!queue.size && !heartbeatDue)) return;
  const batch = [...queue.values()];
  const key = qKey;
  sending = true;
  try {
    const r = await call('observe', {
      deviceToken: joined.deviceToken, sessionId: joined.sessionId, deviceId, deviceLabel, qKey: key, sentAt: Date.now(), obs: batch,
    });
    lastSentAt = Date.now();
    batch.forEach((o) => { if (queue.get(o.card) === o) queue.delete(o.card); });
    saveQueue();
    if (!online) { online = true; render(); }
    if (sync && (r.qKey !== qKey || r.v > sync.v)) sync.pollNow();
  } catch (err) {
    if (FATAL.has(err.code)) {
      fatal(err);
      return;
    }
    online = false;
    renderStatus();
  } finally {
    sending = false;
  }
}

async function remote(cmd) {
  if (!sync) return;
  try {
    const r = await sync.command(cmd);
    if (r.note === 'last') setStatus('That was the last question. End the session from the teacher\'s screen.');
  } catch (err) {
    setStatus(err.message);
  }
}

// ---------- wiring ----------
$('btnJoin').addEventListener('click', () => { unlockAudio(); join($('inCode').value); });
$('inCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') { unlockAudio(); join($('inCode').value); } });
$('inCode').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); });
$('btnScanCode').addEventListener('click', lookForJoinCode);
$('btnTypeCode').addEventListener('click', () => showJoin(''));
$('btnStep').addEventListener('click', () => remote('next'));
$('btnReveal').addEventListener('click', () => remote('reveal'));
$('btnReopen').addEventListener('click', () => remote('reopen'));
$('chipSummary').addEventListener('click', () => {
  const open = $('hudBottom').classList.toggle('expanded');
  $('chipSummary').setAttribute('aria-expanded', String(open));
  $('sumToggle').textContent = open ? 'Hide' : 'Show all';
});
window.addEventListener('online', () => flush());
bindHelp('scanner');
document.addEventListener('pointerdown', unlockAudio, { once: true });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || mode !== 'live') return;
  keepAwake();
  if (!stream) startCamera();
  if (sync) sync.pollNow();
});
window.addEventListener('resize', drawOverlay);
setInterval(flush, FLUSH_MS);
setInterval(() => { if (mode === 'live') renderStatus(); }, 1000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* works without it */ });

const params = new URLSearchParams(location.search);
if (params.get('c')) join(params.get('c'));
else if (joined) goLive();
