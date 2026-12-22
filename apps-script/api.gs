/**
 * Hands Up by Roy-Hart: Apps Script API
 *
 * Deployed as a web app: Execute as Me (the district service account), access Anyone. Access control is
 * enforced in code, not by the deployment (see docs/Hands-Up-Handoff.md, section 3), because a
 * cross-origin fetch from GitHub Pages cannot carry Google login cookies.
 *
 * Phase 0 (spike) surface. No student data is touched yet:
 *   POST ping          round-trip latency and CORS check
 *   POST spikeObserve  lock + cache read-modify-write, the hot path a scanner will use
 *   POST spikePoll     versioned poll, returns {unchanged:true} when nothing changed
 *   GET  ?page=camera  camera test page served by HTML Service (decides Path A vs hybrid)
 *
 * Script Properties (Project Settings), all optional for Phase 0:
 *   PAGES_BASE   default https://csgitspace.github.io/hands-up
 */

var API_VERSION = 1;
var MAX_BODY_CHARS = 20000;
var SPIKE_TTL_S = 3600;

var HANDLERS = {
  ping: function (msg) {
    return { ok: true, serverTime: new Date().toISOString(), echoChars: JSON.stringify(msg.payload || '').length };
  },

  spikeObserve: function (msg) {
    var key = spikeKey_(msg.sessionId);
    var obs = Array.isArray(msg.observations) ? msg.observations.slice(0, 60) : [];
    var lock = LockService.getScriptLock();
    var t0 = Date.now();
    lock.waitLock(5000);
    var lockMs = Date.now() - t0;
    try {
      var cache = CacheService.getScriptCache();
      var state = JSON.parse(cache.get(key) || '{"version":0,"cards":{}}');
      var changed = 0;
      obs.forEach(function (o) {
        var card = Number(o.card);
        if (!(card >= 1 && card <= 40) || !/^[ABCD]$/.test(o.answer)) return;
        if (state.cards[card] !== o.answer) { state.cards[card] = o.answer; changed++; }
      });
      if (changed) {
        state.version++;
        cache.put(key, JSON.stringify(state), SPIKE_TTL_S);
      }
      return { ok: true, version: state.version, changed: changed, lockMs: lockMs };
    } finally {
      lock.releaseLock();
    }
  },

  spikePoll: function (msg) {
    var state = JSON.parse(CacheService.getScriptCache().get(spikeKey_(msg.sessionId)) || '{"version":0,"cards":{}}');
    if (Number(msg.sinceVersion) === state.version) return { ok: true, unchanged: true, version: state.version };
    var counts = { A: 0, B: 0, C: 0, D: 0 };
    Object.keys(state.cards).forEach(function (k) { counts[state.cards[k]]++; });
    return { ok: true, version: state.version, counts: counts, answered: Object.keys(state.cards).length };
  },
};

function doPost(e) {
  var started = Date.now();
  var msg = {};
  var res;
  try {
    var body = (e && e.postData && e.postData.contents) || '';
    if (body.length > MAX_BODY_CHARS) throw apiError_('TOO_LARGE', 'Request is too large.');
    msg = JSON.parse(body || '{}');
    if (msg.apiVersion !== API_VERSION) throw apiError_('VERSION_MISMATCH', 'Please refresh the page: the app was updated.');
    var handler = HANDLERS[msg.action];
    if (!handler) throw apiError_('UNKNOWN_ACTION', 'Unknown action.');
    res = handler(msg);
  } catch (err) {
    res = { ok: false, code: err.code || 'SERVER_ERROR', message: String((err && err.message) || err) };
  }
  res.apiVersion = API_VERSION;
  res.requestId = msg.requestId || null;
  res.serverMs = Date.now() - started;
  return json_(res);
}

function doGet(e) {
  var page = (e && e.parameter && e.parameter.page) || 'camera';
  if (page === 'ping') return json_({ ok: true, apiVersion: API_VERSION, serverTime: new Date().toISOString() });
  var t = HtmlService.createTemplateFromFile('CameraTest');
  t.pagesBase = prop_('PAGES_BASE', 'https://csgitspace.github.io/hands-up');
  return t.evaluate()
    .setTitle('Hands Up · Camera test (Path A)')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/* ============ helpers ============ */

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function apiError_(code, message) {
  var err = new Error(message);
  err.code = code;
  return err;
}

function spikeKey_(sessionId) {
  return 'spike:' + String(sessionId || 'test').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24);
}

function prop_(k, d) {
  var v = PropertiesService.getScriptProperties().getProperty(k);
  v = v ? String(v).trim() : v;
  return v ? v : d;
}
