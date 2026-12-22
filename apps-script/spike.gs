/**
 * Phase 0 diagnostics used by spike/roundtrip.html: a lock + cache read-modify-write and a
 * versioned poll, the same hot path a live session uses. No student data.
 */

var SPIKE_TTL_S = 3600;

function spikeKey_(sessionId) {
  return 'spike:' + String(sessionId || 'test').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24);
}

function spikeObserve_(msg) {
  var key = spikeKey_(msg.sessionId);
  var obs = Array.isArray(msg.observations) ? msg.observations.slice(0, 60) : [];
  var t0 = Date.now();
  return withLock_(function () {
    var lockMs = Date.now() - t0;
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
  });
}

function spikePoll_(msg) {
  var state = JSON.parse(CacheService.getScriptCache().get(spikeKey_(msg.sessionId)) || '{"version":0,"cards":{}}');
  if (Number(msg.sinceVersion) === state.version) return { ok: true, unchanged: true, version: state.version };
  var counts = { A: 0, B: 0, C: 0, D: 0 };
  Object.keys(state.cards).forEach(function (k) { counts[state.cards[k]]++; });
  return { ok: true, version: state.version, counts: counts, answered: Object.keys(state.cards).length };
}
