// Phase 0 scanner diagnostics: live camera + decoder stats + distance trials.

import { ScanEngine } from '../scan/engine.js';
import { RESOLUTIONS, CONTROL_NAMES, listCameras, defaultCamera, openCamera, describeTrack, applyControl, saveCameraId } from '../scan/camera.js';
import { analyzeQuad, answerFor, modulesForVersion, ANSWER_BY_ROTATION, ANSWER_BY_ROTATION_SWAPPED } from '../scan/orientation.js';
import { StabilityTracker } from '../scan/stability.js';
import { parseCardPayload } from '../scan/payload.js';

const $ = (id) => document.getElementById(id);
const SETTINGS_KEY = 'handsup.spike.settings';
const TRIALS_KEY = 'handsup.spike.trials';
const ZXING_VERSION = '3.1.9';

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
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// ---------- state ----------
const video = $('video');
const still = $('still');
const stage = $('stage');
const overlay = $('overlay');
const octx = overlay.getContext('2d');

let stream = null;
let lastFrame = null; // last decode result, for overlay redraws
let frameLog = []; // recent frames for rate/time stats
let cards = new Map(); // card -> latest per-card info
let unknownCodes = new Set();
let sawMirrored = false;
let tracker = new StabilityTracker();
let trial = null;
let trials = store.get(TRIALS_KEY, []);
let workerError = null;

const engine = new ScanEngine({
  onResult: handleResult,
  onError: (err) => { workerError = String(err.message || err); renderAlerts(); },
});

// ---------- settings ----------
for (const [key, r] of Object.entries(RESOLUTIONS)) $('selRes').add(new Option(r.label, key));

const SETTING_FIELDS = {
  selRes: 'value', inMaxFps: 'value', chkMirror: 'checked', selEngine: 'value', inExpected: 'value',
  selTiles: 'value', selGrid: 'value', selBinarizer: 'value', selCpu: 'value', chkHarder: 'checked',
  chkDownscale: 'checked', inTilt: 'value', inReads: 'value', inMinMs: 'value', chkSwap: 'checked',
  inDist: 'value', inDur: 'value', selSize: 'value', selEc: 'value', selAnswer: 'value', inNotes: 'value',
};

function loadSettings() {
  const saved = store.get(SETTINGS_KEY, {});
  for (const [id, prop] of Object.entries(SETTING_FIELDS)) if (id in saved) $(id)[prop] = saved[id];
}

function saveSettings() {
  const out = {};
  for (const [id, prop] of Object.entries(SETTING_FIELDS)) out[id] = $(id)[prop];
  store.set(SETTINGS_KEY, out);
}

function applySettings() {
  const [cols, rows] = $('selGrid').value.split('x').map(Number);
  Object.assign(engine.options, {
    engine: $('selEngine').value,
    tryHarder: $('chkHarder').checked,
    tryDownscale: $('chkDownscale').checked,
    binarizer: $('selBinarizer').value,
    tileMode: $('selTiles').value,
    tileCols: cols,
    tileRows: rows,
    expected: Number($('inExpected').value) || 30,
  });
  engine.maxFps = Math.max(1, Number($('inMaxFps').value) || 15);
  engine.cpuBudget = Number($('selCpu').value) || 0.7;
  const minReads = Math.max(1, Number($('inReads').value) || 2);
  const minMs = Math.max(0, Number($('inMinMs').value) || 0);
  tracker.minReads = minReads;
  tracker.minMs = minMs;
  if (trial) { trial.tracker.minReads = minReads; trial.tracker.minMs = minMs; }
  stage.classList.toggle('mirror', $('chkMirror').checked);
  saveSettings();
  if (lastFrame) drawOverlay(lastFrame);
}

function orientationOptions() {
  return {
    maxTilt: Number($('inTilt').value) || 25,
    mapping: $('chkSwap').checked ? ANSWER_BY_ROTATION_SWAPPED : ANSWER_BY_ROTATION,
  };
}

// ---------- camera ----------
function cameraErrorMessage(err) {
  switch (err && err.name) {
    case 'NotAllowedError': return 'Camera permission was blocked. Click the camera icon in the address bar, allow the camera, and try again.';
    case 'NotFoundError': return 'No camera was found. Check that the document camera is plugged in.';
    case 'NotReadableError': return 'The camera is in use by another program (for example the camera\'s own app, Teams or Meet). Close it and try again.';
    case 'OverconstrainedError': return 'The selected camera is not available any more. Pick another camera.';
    case 'SecurityError': return 'This page is not allowed to use the camera here (it needs HTTPS and permission from the browser).';
    default: return 'Could not start the camera: ' + (err && (err.message || err.name) || err);
  }
}

async function populateCameras(currentId) {
  const cams = await listCameras();
  const sel = $('selCamera');
  sel.innerHTML = '';
  cams.forEach((c, i) => sel.add(new Option(c.label || `Camera ${i + 1}`, c.deviceId)));
  if (currentId) sel.value = currentId;
  return cams;
}

async function startCamera() {
  stopCamera();
  workerError = null;
  const resolution = $('selRes').value;
  let deviceId = $('selCamera').value || undefined;
  try {
    if (!deviceId) {
      // If permission was granted before, labels are visible now and we can open the right camera first time.
      const known = await listCameras();
      if (known.some((c) => c.label)) deviceId = (defaultCamera(known) || {}).deviceId || undefined;
    }
    try {
      stream = await openCamera({ deviceId, resolution });
    } catch (err) {
      if (err.name !== 'OverconstrainedError' || !deviceId) throw err;
      deviceId = undefined;
      stream = await openCamera({ resolution });
    }
    let track = stream.getVideoTracks()[0];
    const cams = await populateCameras(track.getSettings().deviceId);
    // Device labels are hidden until permission is granted, so the first open may not have been
    // the HoverCam. Switch now that we can see the names.
    if (!deviceId) {
      const best = defaultCamera(cams);
      if (best && best.deviceId && best.deviceId !== track.getSettings().deviceId) {
        stream.getTracks().forEach((t) => t.stop());
        stream = await openCamera({ deviceId: best.deviceId, resolution });
        track = stream.getVideoTracks()[0];
      }
    }
    const actualId = track.getSettings().deviceId;
    if (actualId) { $('selCamera').value = actualId; saveCameraId(actualId); }

    still.classList.add('hidden');
    video.classList.remove('hidden');
    video.srcObject = stream;
    await video.play();
    $('empty').classList.add('hidden');
    $('btnCamera').textContent = 'Stop camera';
    $('btnSaveFrame').disabled = false;
    $('btnTrial').disabled = false;
    resetCards();
    showTrackInfo(track);
    engine.start(video);
  } catch (err) {
    stopCamera();
    workerError = cameraErrorMessage(err);
    renderAlerts();
  }
}

function stopCamera() {
  engine.stop();
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
  video.srcObject = null;
  $('btnCamera').textContent = 'Start camera';
  $('btnSaveFrame').disabled = true;
  $('btnTrial').disabled = true;
  if (trial) endTrial();
}

function showTrackInfo(track) {
  const { label, settings, caps } = describeTrack(track);
  const req = RESOLUTIONS[$('selRes').value];
  $('stRes').textContent = `${settings.width}×${settings.height}`;
  $('stResReq').textContent = `requested ${req.width}×${req.height} · ${fmt(settings.frameRate, 0)} fps`;
  stage.style.aspectRatio = `${settings.width} / ${settings.height}`;
  $('trackInfo').textContent = JSON.stringify({ label, settings, capabilities: caps }, null, 2);
  renderControls(track, settings, caps);
  renderAlerts();
}

function renderControls(track, settings, caps) {
  const box = $('controls');
  box.innerHTML = '';
  const names = CONTROL_NAMES.filter((n) => n in caps);
  if (!names.length) {
    box.innerHTML = '<p class="muted">This camera does not offer zoom, focus or exposure controls to the browser.</p>';
    return;
  }
  for (const name of names) {
    const cap = caps[name];
    const wrap = document.createElement('div');
    wrap.className = 'ctl';
    const lab = document.createElement('label');
    lab.textContent = name;
    const val = document.createElement('span');
    val.className = 'mono muted';
    let input;
    if (Array.isArray(cap)) {
      input = document.createElement('select');
      cap.forEach((m) => input.add(new Option(m, m)));
      input.value = settings[name] ?? cap[0];
      val.textContent = '';
    } else if (cap && typeof cap === 'object' && 'max' in cap) {
      input = document.createElement('input');
      input.type = 'range';
      input.min = cap.min;
      input.max = cap.max;
      input.step = cap.step || (cap.max - cap.min) / 100;
      input.value = settings[name] ?? cap.min;
      val.textContent = fmt(Number(input.value), 2);
    } else {
      continue;
    }
    input.setAttribute('aria-label', name);
    input.addEventListener('change', async () => {
      const v = input.type === 'range' ? Number(input.value) : input.value;
      try {
        const got = await applyControl(track, name, v);
        val.textContent = typeof got === 'number' ? fmt(got, 2) : String(got ?? '');
      } catch (err) {
        val.textContent = 'not applied: ' + err.name;
      }
      $('trackInfo').textContent = JSON.stringify(describeTrack(track), null, 2);
    });
    if (input.type === 'range') input.addEventListener('input', () => { val.textContent = fmt(Number(input.value), 2); });
    wrap.append(lab, val, input);
    box.append(wrap);
  }
}

async function loadPhoto(file) {
  stopCamera();
  const bitmap = await createImageBitmap(file);
  still.src = URL.createObjectURL(file);
  still.classList.remove('hidden');
  video.classList.add('hidden');
  $('empty').classList.add('hidden');
  stage.style.aspectRatio = `${bitmap.width} / ${bitmap.height}`;
  $('stRes').textContent = `${bitmap.width}×${bitmap.height}`;
  $('stResReq').textContent = 'loaded photo';
  resetCards();
  try {
    // Feed the same still several times so the stability rule can accept answers.
    for (let i = 0; i < Math.max(2, tracker.minReads); i++) {
      const res = await engine.decodeSource(bitmap);
      res.wallMs = res.totalMs + res.captureMs;
      res.frameTime = performance.now() + i * Math.max(tracker.minMs, 1);
      handleResult(res);
    }
  } catch (err) {
    workerError = String(err.message || err);
    renderAlerts();
  }
}

function saveFrame() {
  if (!video.videoWidth) return;
  const c = document.createElement('canvas');
  c.width = video.videoWidth;
  c.height = video.videoHeight;
  c.getContext('2d').drawImage(video, 0, 0);
  c.toBlob((blob) => download(blob, `hands-up-frame-${stamp()}.png`), 'image/png');
}

// ---------- results ----------
function handleResult(res) {
  const opts = orientationOptions();
  const dets = [];
  for (const r of res.results) {
    const parsed = parseCardPayload(r.text);
    if (!parsed) { unknownCodes.add(r.text); continue; }
    const a = analyzeQuad(r.position, modulesForVersion(r.version));
    if (a.mirrored) sawMirrored = true;
    const answer = answerFor(a, opts);
    dets.push({ card: parsed.number, answer, a, r });
    tracker.observe(parsed.number, answer, res.frameTime);
    const prev = cards.get(parsed.number);
    cards.set(parsed.number, { answer, a, r, lastSeen: performance.now(), reads: (prev ? prev.reads : 0) + 1 });
  }
  if (trial && res.frameTime >= trial.t0) trialFrame(res, dets);

  lastFrame = { ...res, dets };
  frameLog.push({ t: performance.now(), res, n: dets.length });
  if (frameLog.length > 30) frameLog.shift();
  drawOverlay(lastFrame);
  renderStats();
}

function drawOverlay(frame) {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(overlay.clientWidth * dpr);
  const h = Math.round(overlay.clientHeight * dpr);
  if (overlay.width !== w || overlay.height !== h) { overlay.width = w; overlay.height = h; }
  octx.clearRect(0, 0, w, h);
  if (!frame || !frame.width) return;
  // The stage has the frame's aspect ratio, but be safe if it doesn't (object-fit: contain).
  const scale = Math.min(w / frame.width, h / frame.height);
  const ox = (w - frame.width * scale) / 2;
  const oy = (h - frame.height * scale) / 2;
  const mirror = $('chkMirror').checked && !video.classList.contains('hidden');
  const map = (p) => ({ x: ox + (mirror ? frame.width - p.x : p.x) * scale, y: oy + p.y * scale });

  for (const d of frame.dets) {
    const s = tracker.get(d.card);
    const accepted = s && s.accepted;
    const color = d.answer == null ? '#ff5a4f' : accepted === d.answer ? '#3ddc84' : '#ffc542';
    const p = [d.r.position.topLeft, d.r.position.topRight, d.r.position.bottomRight, d.r.position.bottomLeft].map(map);
    octx.lineWidth = Math.max(2, 3 * dpr);
    octx.strokeStyle = color;
    octx.beginPath();
    p.forEach((pt, i) => (i ? octx.lineTo(pt.x, pt.y) : octx.moveTo(pt.x, pt.y)));
    octx.closePath();
    octx.stroke();
    // Dot on the symbol's top-left corner shows which way the decoder thinks is up.
    octx.fillStyle = color;
    octx.beginPath();
    octx.arc(p[0].x, p[0].y, Math.max(3, 4 * dpr), 0, Math.PI * 2);
    octx.fill();

    const c = map(d.a.center);
    const label = `#${d.card} ${d.answer ?? '?'}`;
    const size = Math.max(14 * dpr, Math.min(40 * dpr, d.a.side * scale * 0.28));
    octx.font = `800 ${size}px system-ui, sans-serif`;
    const tw = octx.measureText(label).width;
    const pad = size * 0.3;
    octx.fillStyle = 'rgba(18, 13, 27, 0.78)';
    octx.beginPath();
    octx.roundRect(c.x - tw / 2 - pad, c.y - size / 2 - pad, tw + pad * 2, size + pad * 2, size * 0.4);
    octx.fill();
    octx.fillStyle = color;
    octx.textAlign = 'center';
    octx.textBaseline = 'middle';
    octx.fillText(label, c.x, c.y);
  }
}

function renderStats() {
  const last = frameLog[frameLog.length - 1];
  if (!last) return;
  const span = (last.t - frameLog[0].t) / 1000;
  const fps = frameLog.length > 1 && span > 0 ? (frameLog.length - 1) / span : NaN;
  const r = last.res;
  $('stFps').textContent = fmt(fps, 1);
  $('stMs').textContent = fmt(mean(frameLog.map((f) => f.res.totalMs + f.res.captureMs)), 0);
  $('stMsParts').textContent = `grab ${fmt(r.captureMs)} · read ${fmt(r.readMs)} · p1 ${fmt(r.pass1Ms)} · p2 ${fmt(r.pass2Ms)}${r.tiles ? ` (${r.tiles} tiles)` : ''}`;
  $('stNow').textContent = String(last.n);
  $('stNowSub').textContent = `cards found${unknownCodes.size ? ` · ${unknownCodes.size} other QR` : ''}`;
  $('stAcc').textContent = String(tracker.accepted().size);
  const ppms = lastFrame.dets.map((d) => d.a.ppm);
  $('stPpm').textContent = ppms.length ? fmt(Math.min(...ppms), 1) : '–';
  if (sawMirrored) renderAlerts();
}

function renderCardTable() {
  const tbody = $('cardTable').tBodies[0];
  if (!cards.size) { tbody.innerHTML = '<tr><td colspan="9" class="muted">No cards seen yet.</td></tr>'; return; }
  const now = performance.now();
  const rows = [...cards.keys()].sort((a, b) => a - b).map((n) => {
    const c = cards.get(n);
    const s = tracker.get(n);
    const accepted = s && s.accepted;
    const ago = (now - c.lastSeen) / 1000;
    const nowChip = c.answer == null ? '<span class="chip bad">?</span>' : `<span class="chip ${accepted === c.answer ? 'ok' : 'warn'}">${c.answer}</span>`;
    return `<tr><td><strong>${n}</strong></td><td class="ans">${accepted || '–'}</td><td>${nowChip}</td>` +
      `<td class="num">${fmt(c.a.angle)}</td><td class="num">${c.r.rotation == null ? '–' : fmt(c.r.rotation)}</td>` +
      `<td class="num">${fmt(c.a.tilt)}</td><td class="num">${fmt(c.a.ppm, 1)}</td><td>${c.r.pass}</td>` +
      `<td class="num">${ago < 1 ? 'now' : fmt(ago, 0) + ' s'}</td></tr>`;
  });
  tbody.innerHTML = rows.join('');
}

function renderAlerts() {
  const out = [];
  if (workerError) out.push(`<div class="callout bad">${esc(workerError)}</div>`);
  if (sawMirrored) out.push('<div class="callout warn"><strong>The camera image is mirrored.</strong> Answers are being corrected, but turn mirroring off in the camera\'s own settings so other tools read it correctly.</div>');
  const track = stream && stream.getVideoTracks()[0];
  if (track) {
    const s = track.getSettings();
    if (s.width && s.width < 1920) out.push(`<div class="callout warn">The camera is delivering only ${s.width}×${s.height}. Small cards will only read close up. Try a higher “Ask for” setting, a different USB port (USB 3), or check the camera's own resolution setting.</div>`);
  }
  if (engine.options.engine === 'native' && !engine.capabilities.native) out.push('<div class="callout">BarcodeDetector is not available in this browser, so zxing-wasm is being used.</div>');
  $('alerts').innerHTML = out.join('');
}

function resetCards() {
  cards = new Map();
  unknownCodes = new Set();
  sawMirrored = false;
  tracker.reset();
  frameLog = [];
  lastFrame = null;
  drawOverlay(null);
  renderCardTable();
  renderAlerts();
}

// ---------- trials ----------
function expectedAnswerFn(mode) {
  if (mode === 'pattern') return (n) => 'ABCD'[(n - 1) % 4];
  if (/^[ABCD]$/.test(mode)) return () => mode;
  return null;
}

function startTrial() {
  if (trial) return endTrial();
  const [ec, qz] = $('selEc').value.split('/').map((s) => s.trim());
  const cfg = {
    distanceFt: Number($('inDist').value) || 0,
    duration: Math.max(3, Number($('inDur').value) || 10),
    cardSize: $('selSize').value,
    ec,
    quietZone: Number(qz),
    answerMode: $('selAnswer').value,
    expected: Number($('inExpected').value) || 30,
    notes: $('inNotes').value.trim(),
  };
  trial = {
    cfg,
    t0: performance.now(),
    tracker: new StabilityTracker({ minReads: tracker.minReads, minMs: tracker.minMs }),
    frames: 0, decode: [], perFrame: [], ppm: [],
    firstSeen: new Map(), firstAccepted: new Map(), final: new Map(),
  };
  trial.timer = setInterval(updateTrialLive, 100);
  trial.end = setTimeout(endTrial, cfg.duration * 1000);
  $('btnTrial').textContent = 'Stop trial (Space)';
  $('trialLive').classList.remove('hidden');
  updateTrialLive();
}

function trialFrame(res, dets) {
  const t = res.frameTime - trial.t0;
  trial.frames++;
  trial.decode.push(res.totalMs + res.captureMs);
  trial.perFrame.push(dets.length);
  for (const d of dets) {
    trial.ppm.push(d.a.ppm);
    if (!trial.firstSeen.has(d.card)) trial.firstSeen.set(d.card, t);
    const ch = trial.tracker.observe(d.card, d.answer, res.frameTime);
    if (ch) {
      if (!trial.firstAccepted.has(d.card)) trial.firstAccepted.set(d.card, { answer: ch.answer, t: ch.t - trial.t0 });
      trial.final.set(d.card, ch.answer);
    }
  }
}

function updateTrialLive() {
  if (!trial) return;
  const t = (performance.now() - trial.t0) / 1000;
  $('trialTimer').textContent = `${fmt(t, 1)} s`;
  $('trialNow').textContent = `${trial.firstSeen.size} seen · ${trial.firstAccepted.size} accepted of ${trial.cfg.expected} expected · ${trial.frames} frames`;
}

function summarize(tr) {
  const { cfg } = tr;
  const expect = expectedAnswerFn(cfg.answerMode);
  let within2 = 0;
  for (const [card, fa] of tr.firstAccepted) if (fa.t <= 2000 && (!expect || fa.answer === expect(card))) within2++;
  let judged = 0;
  let correct = 0;
  if (expect) for (const [card, ans] of tr.final) { judged++; if (ans === expect(card)) correct++; }
  const track = stream && stream.getVideoTracks()[0];
  const s = track ? track.getSettings() : {};
  const elapsed = (performance.now() - tr.t0) / 1000;
  return {
    when: new Date().toISOString(),
    distanceFt: cfg.distanceFt,
    cardSize: cfg.cardSize,
    ec: cfg.ec,
    quietZone: cfg.quietZone,
    answerMode: cfg.answerMode,
    expected: cfg.expected,
    durationS: Math.round(elapsed * 10) / 10,
    seen: tr.firstSeen.size,
    accepted: tr.firstAccepted.size,
    within2sPct: (within2 / cfg.expected) * 100,
    correctPct: judged ? (correct / judged) * 100 : null,
    perFramePct: (mean(tr.perFrame) / cfg.expected) * 100,
    medianAcceptMs: quantile([...tr.firstAccepted.values()].map((x) => x.t), 0.5),
    decodeAvgMs: mean(tr.decode),
    decodeP95Ms: quantile(tr.decode, 0.95),
    fps: tr.frames / elapsed,
    ppmMin: tr.ppm.length ? Math.min(...tr.ppm) : null,
    ppmMedian: quantile(tr.ppm, 0.5),
    resolution: s.width ? `${s.width}x${s.height}` : '',
    camera: track ? track.label : '',
    engine: engine.options.engine,
    tileMode: `${engine.options.tileMode} ${engine.options.tileCols}x${engine.options.tileRows}`,
    tryHarder: engine.options.tryHarder,
    missing: Array.from({ length: cfg.expected }, (_, i) => i + 1).filter((n) => !tr.firstAccepted.has(n)).join(' '),
    notes: cfg.notes,
  };
}

function endTrial() {
  if (!trial) return;
  clearInterval(trial.timer);
  clearTimeout(trial.end);
  trials.push(summarize(trial));
  store.set(TRIALS_KEY, trials);
  trial = null;
  $('btnTrial').textContent = 'Start trial (Space)';
  $('trialLive').classList.add('hidden');
  renderTrials();
}

function renderTrials() {
  const tbody = $('trialTable').tBodies[0];
  if (!trials.length) { tbody.innerHTML = '<tr><td colspan="8" class="muted">No trials yet.</td></tr>'; return; }
  tbody.innerHTML = trials.map((t, i) => {
    const passCls = t.within2sPct >= 95 ? 'ok' : t.within2sPct >= 80 ? 'warn' : 'bad';
    return `<tr title="${esc(t.notes)}"><td>${i + 1}</td><td class="num">${t.distanceFt}</td><td>${esc(t.cardSize)} ${esc(t.ec)}/${t.quietZone}</td>` +
      `<td class="num"><span class="chip ${passCls}">${fmt(t.within2sPct)}%</span></td><td class="num">${t.correctPct == null ? '–' : fmt(t.correctPct) + '%'}</td>` +
      `<td class="num">${fmt(t.perFramePct)}%</td><td class="num">${fmt(t.decodeAvgMs)}</td><td class="num">${fmt(t.ppmMin, 1)}</td></tr>`;
  }).join('');
}

const TRIAL_COLUMNS = [
  ['when', 'Time'], ['distanceFt', 'Distance ft'], ['cardSize', 'Card'], ['ec', 'EC'], ['quietZone', 'QZ'],
  ['answerMode', 'Holding'], ['expected', 'Expected'], ['seen', 'Seen'], ['accepted', 'Accepted'],
  ['within2sPct', '≤2 s %'], ['correctPct', 'Correct %'], ['perFramePct', 'Per-frame %'], ['medianAcceptMs', 'Median accept ms'],
  ['decodeAvgMs', 'Decode avg ms'], ['decodeP95Ms', 'Decode p95 ms'], ['fps', 'FPS'], ['ppmMin', 'px/mod min'],
  ['ppmMedian', 'px/mod median'], ['resolution', 'Resolution'], ['camera', 'Camera'], ['engine', 'Engine'],
  ['tileMode', 'Tiles'], ['tryHarder', 'Try harder'], ['missing', 'Missing cards'], ['notes', 'Notes'],
];

function cell(v) {
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(1);
  return v == null ? '' : String(v);
}

function trialsMarkdown() {
  const cols = TRIAL_COLUMNS.filter(([k]) => !['camera', 'engine', 'tryHarder'].includes(k));
  const head = `| ${cols.map(([, h]) => h).join(' | ')} |\n|${cols.map(() => '---').join('|')}|\n`;
  return head + trials.map((t) => `| ${cols.map(([k]) => cell(k === 'when' ? t.when.slice(0, 16).replace('T', ' ') : t[k]).replace(/\|/g, '/')).join(' | ')} |`).join('\n');
}

function trialsCsv() {
  const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
  return [TRIAL_COLUMNS.map(([, h]) => q(h)).join(','), ...trials.map((t) => TRIAL_COLUMNS.map(([k]) => q(cell(t[k]))).join(','))].join('\r\n');
}

function setupInfo() {
  const track = stream && stream.getVideoTracks()[0];
  return JSON.stringify({
    when: new Date().toISOString(),
    userAgent: navigator.userAgent,
    cpuThreads: navigator.hardwareConcurrency,
    deviceMemoryGB: navigator.deviceMemory,
    screen: `${screen.width}x${screen.height} @${window.devicePixelRatio}x`,
    zxingWasm: ZXING_VERSION,
    worker: engine.capabilities,
    decoder: engine.options,
    stability: { minReads: tracker.minReads, minMs: tracker.minMs },
    track: track ? describeTrack(track) : null,
  }, null, 2);
}

// ---------- helpers ----------
function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

async function copy(text, btn) {
  const old = btn.textContent;
  try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; } catch { btn.textContent = 'Copy failed'; }
  setTimeout(() => { btn.textContent = old; }, 1500);
}

// ---------- wiring ----------
loadSettings();
applySettings();
renderTrials();
engine.ready.then((caps) => {
  $('engineNote').textContent = `Decoder: zxing-wasm ${ZXING_VERSION} in a Web Worker${caps.offscreen ? '' : ' (no OffscreenCanvas: frames are read on the page)'}. BarcodeDetector: ${caps.native ? 'available' : 'not available in this browser'}.`;
  renderAlerts();
});

$('btnCamera').addEventListener('click', () => (stream ? stopCamera() : startCamera()));
$('selCamera').addEventListener('change', () => { if (stream) startCamera(); });
$('selRes').addEventListener('change', () => { saveSettings(); if (stream) startCamera(); });
$('inPhoto').addEventListener('change', (e) => { if (e.target.files[0]) loadPhoto(e.target.files[0]); e.target.value = ''; });
$('btnSaveFrame').addEventListener('click', saveFrame);
$('btnResetCards').addEventListener('click', resetCards);
$('btnTrial').addEventListener('click', startTrial);
$('btnCopyMd').addEventListener('click', (e) => copy(trialsMarkdown(), e.currentTarget));
$('btnCsv').addEventListener('click', () => download(new Blob([trialsCsv()], { type: 'text/csv' }), `hands-up-trials-${stamp()}.csv`));
$('btnCopySetup').addEventListener('click', (e) => copy(setupInfo(), e.currentTarget));
$('btnClearTrials').addEventListener('click', () => {
  if (!trials.length || !confirm('Delete all recorded trials from this browser?')) return;
  trials = [];
  store.set(TRIALS_KEY, trials);
  renderTrials();
});
for (const id of Object.keys(SETTING_FIELDS)) {
  if (['selRes', 'selCamera'].includes(id)) continue;
  $(id).addEventListener('change', () => { applySettings(); renderAlerts(); });
}
// Space starts/stops a trial from anywhere except form fields. A focused button would otherwise
// also "click" on Space (on keyup), so swallow that too.
const spaceForTrial = (e) => e.code === 'Space' && !/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName);
document.addEventListener('keydown', (e) => {
  if (!spaceForTrial(e)) return;
  e.preventDefault();
  if (!e.repeat && !$('btnTrial').disabled) startTrial();
});
document.addEventListener('keyup', (e) => { if (spaceForTrial(e)) e.preventDefault(); });
window.addEventListener('resize', () => drawOverlay(lastFrame));
setInterval(renderCardTable, 300);
