// Phase 0 iPad sweep scanner: the teacher walks or pans the room with a dedicated iPad, and every
// card's answer is kept once captured (the stability rule persists answers after a card leaves view).

import { ScanEngine } from '../scan/engine.js';
import { listCameras, openCamera, describeTrack } from '../scan/camera.js';
import { analyzeQuad, answerFor, modulesForVersion } from '../scan/orientation.js';
import { StabilityTracker } from '../scan/stability.js';
import { parseCardPayload } from '../scan/payload.js';
import { expectedAnswerFn, sweepSummary } from '../scan/trial-stats.js';
import { frameToCanvas, drawCard, COLORS } from '../scan/overlay.js';

const $ = (id) => document.getElementById(id);
const SETTINGS_KEY = 'handsup.sweep.settings';
const RESULTS_KEY = 'handsup.sweep.results';

const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* not persisted */ }
  },
};
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN);
const quantile = (a, q) => {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};
const fmt = (x, d = 0) => (Number.isFinite(x) ? x.toFixed(d) : '–');
const secs = (ms) => (ms == null ? '–' : (ms / 1000).toFixed(1));

// ---------- state ----------
const video = $('video');
const overlay = $('overlay');
const octx = overlay.getContext('2d');

let stream = null;
let tracker = new StabilityTracker({ minReads: 2, minMs: 150 });
let roundStart = performance.now();
let captured = new Map(); // card -> {answer, t}: first accepted answer since the last reset
let final = new Map(); // card -> latest accepted answer
let sweep = null;
let timerId = 0;
let lastFrame = null;
let frameLog = [];
let results = store.get(RESULTS_KEY, []);
let audio = null;
let wakeLock = null;

const engine = new ScanEngine({ onResult: handleResult, onError: (err) => setStatusError(err.message) });
engine.maxFps = 15;
engine.cpuBudget = 0.9; // a dedicated iPad has nothing else to do

// ---------- settings ----------
const FIELDS = {
  inExpected: 'value', selHolding: 'value', selSize: 'value', selStyle: 'value', inNotes: 'value', chkSound: 'checked',
  selRes: 'value', selTiles: 'value', inReads: 'value', inMinMs: 'value', inTilt: 'value', chkHarder: 'checked',
};
const expected = () => Math.max(1, Math.min(40, Number($('inExpected').value) || 30));
const holding = () => $('selHolding').value;

function loadSettings() {
  const saved = store.get(SETTINGS_KEY, {});
  for (const [id, prop] of Object.entries(FIELDS)) if (id in saved) $(id)[prop] = saved[id];
}

function applySettings() {
  const out = {};
  for (const [id, prop] of Object.entries(FIELDS)) out[id] = $(id)[prop];
  store.set(SETTINGS_KEY, out);
  Object.assign(engine.options, { tryHarder: $('chkHarder').checked, tileMode: $('selTiles').value, expected: expected() });
  tracker.minReads = Math.max(1, Number($('inReads').value) || 2);
  tracker.minMs = Math.max(0, Number($('inMinMs').value) || 0);
  renderChips();
}

// ---------- camera ----------
function cameraErrorMessage(err) {
  switch (err && err.name) {
    case 'NotAllowedError': return 'Camera access was blocked. On the iPad, open Settings → Safari → Camera and choose Allow (or Ask), then try again.';
    case 'NotFoundError': return 'No camera was found.';
    case 'NotReadableError': return 'The camera is busy in another app. Close it and try again.';
    default: return 'Could not start the camera: ' + ((err && (err.message || err.name)) || err);
  }
}

async function startCamera() {
  $('startError').textContent = '';
  unlockAudio();
  try {
    await engine.ready;
  } catch (err) {
    $('startError').textContent = err.message;
    return;
  }
  stopCamera();
  const resolution = $('selRes').value;
  const deviceId = $('selCamera').value || undefined;
  try {
    try {
      stream = await openCamera({ deviceId, resolution });
    } catch (err) {
      if (!deviceId) throw err;
      stream = await openCamera({ resolution }); // the chosen camera went away
    }
    const track = stream.getVideoTracks()[0];
    track.addEventListener('ended', () => showStart('The camera stopped. Tap Start camera to continue.'));
    video.srcObject = stream;
    await video.play();
    await populateCameras(track.getSettings().deviceId);
    $('startScreen').classList.add('hidden');
    keepAwake();
    engine.start(video);
    renderStatus();
  } catch (err) {
    stopCamera();
    showStart(cameraErrorMessage(err));
  }
}

function stopCamera() {
  engine.stop();
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
}

function showStart(message) {
  stopCamera();
  if (sweep) endSweep(false);
  $('startError').textContent = message || '';
  $('startScreen').classList.remove('hidden');
}

async function populateCameras(currentId) {
  const cams = await listCameras();
  const sel = $('selCamera');
  sel.innerHTML = '';
  cams.forEach((c, i) => sel.add(new Option(c.label || `Camera ${i + 1}`, c.deviceId)));
  if (currentId) sel.value = currentId;
}

async function keepAwake() {
  try {
    if (navigator.wakeLock && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen');
  } catch { /* not supported or refused: the iPad may dim */ }
}

// ---------- feedback ----------
function unlockAudio() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!audio && AC) audio = new AC();
    if (audio && audio.state === 'suspended') audio.resume();
  } catch { /* no sound */ }
}

function beep() {
  if (!audio || !$('chkSound').checked) return;
  const t = audio.currentTime;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.frequency.value = 1320;
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.25, t + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
  osc.connect(gain);
  gain.connect(audio.destination);
  osc.start(t);
  osc.stop(t + 0.13);
}

function flash() {
  const el = $('flash');
  el.classList.add('on');
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('on')));
}

let toastTimer = 0;
function toast(html) {
  const el = $('toast');
  el.innerHTML = html;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 6000);
}

// ---------- chips ----------
function renderChips() {
  const n = expected();
  $('chips').innerHTML = Array.from({ length: n }, (_, i) => `<div class="chip-n" id="chip${i + 1}">${i + 1}<small></small></div>`).join('');
  for (const card of final.keys()) updateChip(card, false);
  $('expectedOut').textContent = String(n);
  updateCount();
}

function updateChip(card, pop) {
  const el = $('chip' + card);
  if (!el) return;
  const answer = final.get(card);
  const expect = expectedAnswerFn(holding());
  el.classList.toggle('got', !!answer);
  el.classList.toggle('wrong', !!(answer && expect && answer !== expect(card)));
  el.querySelector('small').textContent = answer || '';
  if (pop) {
    el.classList.remove('pop');
    void el.offsetWidth; // restart the animation
    el.classList.add('pop');
  }
}

const capturedCount = () => [...captured.keys()].filter((c) => c >= 1 && c <= expected()).length;
const updateCount = () => { $('count').textContent = String(capturedCount()); };

// ---------- scanning ----------
function handleResult(res) {
  if (res.frameTime < roundStart) return; // grabbed before a reset
  const opts = { maxTilt: Number($('inTilt').value) || 25 };
  const dets = [];
  for (const r of res.results) {
    const parsed = parseCardPayload(r.text);
    if (!parsed) continue;
    const a = analyzeQuad(r.position, modulesForVersion(r.version));
    const answer = answerFor(a, opts);
    dets.push({ card: parsed.number, answer, a, r });
    if (sweep) {
      sweep.ppm.push(a.ppm);
      if (answer == null) sweep.tilted++;
    }
    const change = tracker.observe(parsed.number, answer, res.frameTime);
    if (change) onAccepted(change);
  }
  if (sweep) {
    sweep.frames++;
    sweep.decode.push(res.totalMs + res.captureMs);
  }
  lastFrame = { ...res, dets };
  frameLog.push({ t: performance.now(), ms: res.totalMs + res.captureMs });
  if (frameLog.length > 20) frameLog.shift();
  drawOverlay();
  renderStatus();
}

function onAccepted(change) {
  const isNew = !captured.has(change.card);
  if (isNew) captured.set(change.card, { answer: change.answer, t: change.t - roundStart });
  final.set(change.card, change.answer);
  updateChip(change.card, isNew);
  if (isNew) { beep(); flash(); }
  updateCount();
  if (sweep && capturedCount() >= expected()) endSweep(true);
}

function drawOverlay() {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(overlay.clientWidth * dpr);
  const h = Math.round(overlay.clientHeight * dpr);
  if (overlay.width !== w || overlay.height !== h) { overlay.width = w; overlay.height = h; }
  octx.clearRect(0, 0, w, h);
  const frame = lastFrame;
  if (!frame || !frame.width || !stream) return;
  const { map, scale } = frameToCanvas(frame.width, frame.height, w, h, { fit: 'cover' });
  for (const d of frame.dets) {
    const s = tracker.get(d.card);
    const color = d.answer == null ? COLORS.bad : s && s.accepted === d.answer ? COLORS.ok : COLORS.pending;
    const p = d.r.position;
    drawCard(octx, [p.topLeft, p.topRight, p.bottomRight, p.bottomLeft].map(map), map(d.a.center), `#${d.card} ${d.answer ?? '?'}`, {
      color,
      lineWidth: Math.max(2, 3 * dpr),
      fontSize: Math.max(15 * dpr, Math.min(44 * dpr, d.a.side * scale * 0.3)),
    });
  }
}

function setStatusError(message) {
  $('status').innerHTML = `<span style="color:#ff8a80"><b>${message.replace(/</g, '&lt;')}</b></span>`;
}

function renderStatus() {
  const track = stream && stream.getVideoTracks()[0];
  const st = track ? track.getSettings() : {};
  const span = frameLog.length > 1 ? (frameLog[frameLog.length - 1].t - frameLog[0].t) / 1000 : 0;
  const fps = span > 0 ? (frameLog.length - 1) / span : NaN;
  const ppms = lastFrame ? lastFrame.dets.map((d) => d.a.ppm) : [];
  $('status').innerHTML = [
    `<span><b>${st.width || '–'}×${st.height || '–'}</b> camera</span>`,
    `<span><b>${fmt(fps, 1)}</b> frames/s</span>`,
    `<span><b>${fmt(mean(frameLog.map((f) => f.ms)))}</b> ms/frame</span>`,
    `<span><b>${lastFrame ? lastFrame.dets.length : 0}</b> in view</span>`,
    `<span>smallest <b>${ppms.length ? fmt(Math.min(...ppms), 1) : '–'}</b> px/module</span>`,
  ].join('');
}

// ---------- sweeps ----------
function resetRound() {
  tracker.reset();
  captured = new Map();
  final = new Map();
  roundStart = performance.now();
  lastFrame = null;
  drawOverlay();
  renderChips();
}

function startSweep() {
  if (sweep) { endSweep(false); return; }
  unlockAudio();
  $('toast').classList.add('hidden');
  resetRound();
  sweep = { t0: roundStart, frames: 0, decode: [], ppm: [], tilted: 0 };
  $('btnSweep').textContent = 'Stop';
  $('btnSweep').classList.add('stop');
  clearInterval(timerId);
  timerId = setInterval(() => { $('timer').textContent = `${secs(performance.now() - sweep.t0)} s`; }, 100);
}

function endSweep(allCaptured) {
  const s = sweep;
  if (!s) return;
  sweep = null;
  clearInterval(timerId);
  $('btnSweep').textContent = 'Start sweep';
  $('btnSweep').classList.remove('stop');
  const elapsed = performance.now() - s.t0;
  $('timer').textContent = `${secs(elapsed)} s`;

  const sum = sweepSummary({ expected: expected(), firstAccepted: captured, final, mode: holding() });
  const track = stream && stream.getVideoTracks()[0];
  const st = track ? track.getSettings() : {};
  const dev = window.HandsUpDevice ? window.HandsUpDevice.collect() : {};
  const row = {
    when: new Date().toISOString(),
    cardSize: $('selSize').value,
    style: $('selStyle').value,
    holding: holding(),
    expected: expected(),
    durationS: elapsed / 1000,
    endedBy: allCaptured ? 'all captured' : 'stopped',
    ...sum,
    t50s: sum.t50 == null ? null : sum.t50 / 1000,
    t90s: sum.t90 == null ? null : sum.t90 / 1000,
    t95s: sum.t95 == null ? null : sum.t95 / 1000,
    t100s: sum.t100 == null ? null : sum.t100 / 1000,
    frames: s.frames,
    fps: s.frames / (elapsed / 1000),
    decodeAvgMs: mean(s.decode),
    decodeP95Ms: quantile(s.decode, 0.95),
    ppmMin: s.ppm.length ? Math.min(...s.ppm) : null,
    ppmMedian: quantile(s.ppm, 0.5),
    tiltedReads: s.tilted,
    resolution: st.width ? `${st.width}x${st.height}` : '',
    camera: track ? track.label : '',
    device: [dev.device, dev.osVersionFromUA || (dev.osAtLeast ? dev.osAtLeast + '+' : '')].filter(Boolean).join(' '),
    stable: `${tracker.minReads} reads / ${tracker.minMs} ms`,
    tryHarder: engine.options.tryHarder,
    tiles: engine.options.tileMode,
    notes: $('inNotes').value.trim(),
  };
  results.push(row);
  store.set(RESULTS_KEY, results);
  renderResults();
  toast(
    `<div class="big">${row.captured} / ${row.expected} in ${secs(elapsed)} s</div>` +
    `<div>95% at ${secs(sum.t95)} s · all at ${secs(sum.t100)} s${sum.correctPct == null ? '' : ` · ${fmt(sum.correctPct)}% correct`}</div>` +
    (sum.missing.length ? `<div class="muted">Missing: ${sum.missing.join(', ')}</div>` : '') +
    (sum.wrong.length ? `<div style="color:#b3261e">Wrong: ${sum.wrong.join(', ')}</div>` : ''),
  );
}

// ---------- results ----------
function renderResults() {
  const tbody = $('results').tBodies[0];
  if (!results.length) { tbody.innerHTML = '<tr><td colspan="6" class="muted">No sweeps yet.</td></tr>'; return; }
  tbody.innerHTML = results.map((r, i) =>
    `<tr><td>${i + 1}</td><td class="num">${r.captured}/${r.expected}</td><td class="num">${secs(r.t95)}</td><td class="num">${secs(r.t100)}</td>` +
    `<td class="num">${r.correctPct == null ? '–' : fmt(r.correctPct) + '%'}</td><td class="num">${fmt(r.decodeAvgMs)}</td></tr>`).join('');
}

const COLUMNS = [
  ['when', 'Time'], ['device', 'Device'], ['cardSize', 'Card'], ['style', 'Sweep'], ['holding', 'Holding'], ['expected', 'Expected'],
  ['captured', 'Got'], ['capturedPct', 'Got %'], ['t50s', '50% s'], ['t90s', '90% s'], ['t95s', '95% s'], ['t100s', 'All s'],
  ['correctPct', 'Correct %'], ['wrong', 'Wrong'], ['missing', 'Missing'], ['durationS', 'Duration s'], ['endedBy', 'Ended'],
  ['decodeAvgMs', 'Decode avg ms'], ['decodeP95Ms', 'Decode p95 ms'], ['fps', 'FPS'], ['ppmMin', 'px/mod min'], ['ppmMedian', 'px/mod median'],
  ['tiltedReads', 'Tilted reads'], ['resolution', 'Resolution'], ['stable', 'Stability'], ['tiles', 'Tiles'], ['notes', 'Notes'],
];

function cell(k, v) {
  if (k === 'when') return v.slice(0, 16).replace('T', ' ');
  if (Array.isArray(v)) return v.join(' ');
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(1);
  return v == null ? '' : String(v);
}

function markdown() {
  const head = `| ${COLUMNS.map(([, h]) => h).join(' | ')} |\n|${COLUMNS.map(() => '---').join('|')}|\n`;
  return head + results.map((r) => `| ${COLUMNS.map(([k]) => cell(k, r[k]).replace(/\|/g, '/')).join(' | ')} |`).join('\n');
}

function csv() {
  const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
  return [COLUMNS.map(([, h]) => q(h)).join(','), ...results.map((r) => COLUMNS.map(([k]) => q(cell(k, r[k]))).join(','))].join('\r\n');
}

function deviceInfo() {
  const track = stream && stream.getVideoTracks()[0];
  return JSON.stringify({
    when: new Date().toISOString(),
    device: window.HandsUpDevice ? window.HandsUpDevice.collect() : null,
    decoder: { ...engine.capabilities, options: engine.options },
    stability: { minReads: tracker.minReads, minMs: tracker.minMs },
    track: track ? describeTrack(track) : null,
  }, null, 2);
}

async function copy(text, btn) {
  const old = btn.textContent;
  try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; } catch { btn.textContent = 'Copy failed'; }
  setTimeout(() => { btn.textContent = old; }, 1500);
}

// ---------- wiring ----------
loadSettings();
applySettings();
renderResults();
engine.ready.catch((err) => {
  $('startError').textContent = err.message;
  $('btnStart').disabled = true;
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('../sw.js').catch(() => { /* works without it */ });

$('btnStart').addEventListener('click', startCamera);
$('btnSweep').addEventListener('click', startSweep);
$('btnReset').addEventListener('click', () => { if (sweep) { sweep = null; clearInterval(timerId); $('btnSweep').textContent = 'Start sweep'; $('btnSweep').classList.remove('stop'); } $('timer').textContent = ''; resetRound(); });
$('btnMenu').addEventListener('click', () => $('drawer').classList.remove('hidden'));
$('btnClose').addEventListener('click', () => $('drawer').classList.add('hidden'));
$('toast').addEventListener('click', () => $('toast').classList.add('hidden'));
$('btnCopyMd').addEventListener('click', (e) => copy(markdown(), e.currentTarget));
$('btnCopyDevice').addEventListener('click', (e) => copy(deviceInfo(), e.currentTarget));
$('btnCsv').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv()], { type: 'text/csv' }));
  a.download = `hands-up-sweeps-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});
$('btnClear').addEventListener('click', () => {
  if (!results.length || !confirm('Delete all recorded sweeps from this iPad?')) return;
  results = [];
  store.set(RESULTS_KEY, results);
  renderResults();
});
for (const id of Object.keys(FIELDS)) {
  $(id).addEventListener('change', () => {
    applySettings();
    if ((id === 'selRes') && stream) startCamera();
  });
}
$('selCamera').addEventListener('change', () => { if (stream) startCamera(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !stream) return;
  const track = stream.getVideoTracks()[0];
  if (!track || track.readyState === 'ended') showStart('The camera paused while the iPad was asleep. Tap Start camera to continue.');
  else keepAwake();
});
window.addEventListener('resize', drawOverlay);
