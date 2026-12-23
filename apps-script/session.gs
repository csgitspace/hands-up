/**
 * Hands Up: live sessions.
 *
 * Each session's live state is one JSON value in CacheService ("sess:<id>", a few KB for 30
 * students), changed only under the script lock. Every change bumps `v`; clients poll with the last
 * `v` they saw and get {unchanged:true} until something changes.
 *
 * Roles (privacy rules, handoff section 6):
 *   control  the teacher who started it (teacher token): sees names, answers, the correct answer
 *   scan     scanners joined by code (device token): send observations and act as a remote
 *            (next/close/reveal/reopen); never receive names or the correct answer
 *   present  the classroom panel (device token): anonymous counts only; the correct answer and the
 *            answer distribution only after reveal
 *
 * Flow: lobby -> question_open -> question_closed -> revealed -> (next question) ... -> ended.
 * Observations count while a question is open, plus GRACE_MS after it closes (by observation
 * time). A question's responses are written to Sheets once: when it is revealed (after the grace
 * window) or when the session moves on, so losing the cache costs at most the current question.
 */

var SESSION_TTL_S = 21600;
var GRACE_MS = 1500;
var JOIN_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ'; // no vowels: no accidental words; no I/O to misread
var REMOTE_COMMANDS = { next: true, close: true, reveal: true, reopen: true };

/* ============ pure state machine (unit tested) ============ */

function newSessionState_(o) {
  return {
    v: 1, id: o.sessionId, teacher: o.teacherEmail, classId: o.classId, className: o.className,
    setId: o.setId || '', setTitle: o.setTitle || '',
    joinCode: o.joinCode, scanToken: o.scanToken, presentToken: o.presentToken,
    status: 'lobby', qIndex: -1, current: null, quickCount: 0,
    questions: o.questions, // [{id, text, A, B, C, D, correct}]
    roster: o.roster, // [{c: card, k: studentKey, n: display name}]
    answers: {}, // card -> {a: letter, f: first seen ms, t: latest ms}
    openedAt: 0, closedAt: 0, persisted: false,
    scanners: {}, history: [], startedAt: o.now, endedAt: 0,
  };
}

function questionKey_(s) {
  return s.current ? s.current.id + '@' + s.openedAt : '';
}

function counts_(answers) {
  var c = { A: 0, B: 0, C: 0, D: 0 };
  Object.keys(answers).forEach(function (k) { c[answers[k].a]++; });
  return c;
}

/**
 * Freeze the current question into history and queue its responses for Sheets (once). A reopened
 * question replaces its own history entry instead of adding a second one.
 */
function recordCurrent_(s, persist) {
  if (!s.current || s.persisted) return;
  var ans = [];
  for (var i = 0; i < MAX_CARDS; i++) ans.push('-');
  Object.keys(s.answers).forEach(function (card) { ans[Number(card) - 1] = s.answers[card].a; });
  var entry = { id: s.current.id, index: s.current.index, quick: !!s.current.quick, correct: s.current.correct || '', ans: ans.join('') };
  if (typeof s.historySlot === 'number') s.history[s.historySlot] = entry;
  else s.history.push(entry);
  s.historySlot = null;
  persist.push({ question: JSON.parse(JSON.stringify(s.current)), answers: JSON.parse(JSON.stringify(s.answers)) });
  s.persisted = true;
}

function closeCurrent_(s, now) {
  if (s.status !== 'question_open') return false;
  s.status = 'question_closed';
  s.closedAt = now;
  return true;
}

function openQuestion_(s, q, now, persist) {
  if (s.status === 'question_open') closeCurrent_(s, now);
  recordCurrent_(s, persist);
  s.current = q;
  if (!q.quick) s.qIndex = q.index;
  s.status = 'question_open';
  s.answers = {};
  s.openedAt = now;
  s.closedAt = 0;
  s.persisted = false;
  s.historySlot = null;
}

/**
 * Apply a command. Mutates s. Returns {changed, persist: [records for Sheets], ended, note}.
 * Commands: next, open {index}, quick, close, reveal {correct?}, reopen, end.
 */
function sessionCommand_(s, role, cmd, args, now) {
  args = args || {};
  if (s.status === 'ended') throw apiError_('SESSION_ENDED', 'This session has ended.');
  if (role === 'present' || (role === 'scan' && !REMOTE_COMMANDS[cmd])) throw apiError_('FORBIDDEN', 'This device cannot do that.');
  var out = { changed: false, persist: [], ended: false, note: '' };

  if (cmd === 'next') {
    if (s.status === 'lobby' || s.status === 'revealed') {
      var nextIndex = s.qIndex + 1;
      if (nextIndex >= s.questions.length) {
        out.note = s.questions.length ? 'last' : 'no_questions';
        return out;
      }
      cmd = 'open';
      args = { index: nextIndex };
    } else if (s.status === 'question_open') {
      cmd = 'close';
    } else if (s.status === 'question_closed') {
      cmd = 'reveal';
    }
  }

  switch (cmd) {
    case 'open': {
      var i = Number(args.index);
      var q = s.questions[i];
      if (!q || Math.floor(i) !== i) throw apiError_('BAD_REQUEST', 'There is no question ' + (i + 1) + '.');
      openQuestion_(s, { id: q.id, index: i, text: q.text, A: q.A, B: q.B, C: q.C, D: q.D, correct: q.correct || '', quick: false }, now, out.persist);
      out.changed = true;
      break;
    }
    case 'quick':
      s.quickCount++;
      openQuestion_(s, { id: 'quick-' + s.quickCount, index: -1, text: '', A: '', B: '', C: '', D: '', correct: '', quick: true }, now, out.persist);
      out.changed = true;
      break;
    case 'close':
      out.changed = closeCurrent_(s, now);
      break;
    case 'reveal':
      if (s.status === 'question_open') closeCurrent_(s, now);
      if (s.status !== 'question_closed') break;
      if (s.current.quick && /^[ABCD]$/.test(str_(args.correct))) s.current.correct = str_(args.correct);
      s.status = 'revealed';
      if (now - s.closedAt >= GRACE_MS) recordCurrent_(s, out.persist); // else when the session moves on
      out.changed = true;
      break;
    case 'reopen':
      // Closed or revealed by mistake, or a few students still need to answer: answers are kept.
      if (!s.current || (s.status !== 'question_closed' && s.status !== 'revealed')) break;
      if (s.persisted) {
        s.historySlot = s.history.length - 1;
        s.persisted = false;
      }
      s.status = 'question_open';
      s.closedAt = 0;
      out.changed = true;
      break;
    case 'end':
      closeCurrent_(s, now);
      recordCurrent_(s, out.persist);
      s.status = 'ended';
      s.endedAt = now;
      out.changed = true;
      out.ended = true;
      break;
    default:
      throw apiError_('BAD_REQUEST', 'Unknown command.');
  }
  return out;
}

/**
 * Apply a scanner's observations. Mutates s. obs: [{card, answer, t}], t on the scanner's clock;
 * offsetMs converts scanner time to server time. qKey must match the open question, so a late
 * batch from the previous question can never count toward the next one.
 */
function sessionObserve_(s, deviceId, label, qKey, obs, offsetMs, now) {
  if (s.status === 'ended') throw apiError_('SESSION_ENDED', 'This session has ended.');
  var out = { changed: !s.scanners[deviceId], accepted: 0 };
  s.scanners[deviceId] = { seen: now, label: clip_(label, 40) || 'Scanner' };
  var live = s.current && qKey === questionKey_(s) && (s.status === 'question_open' || s.closedAt > 0);
  if (!live) return out;
  var onRoster = {};
  s.roster.forEach(function (r) { onRoster[r.c] = true; });
  obs.forEach(function (o) {
    var card = Number(o.card);
    var a = str_(o.answer);
    var t = Number(o.t) + offsetMs;
    if (!onRoster[card] || !/^[ABCD]$/.test(a) || !(t >= s.openedAt - 1000)) return;
    // A letter this question doesn't offer (C on a true/false question) is a card held the wrong way:
    // leave the student "not yet answered" so the teacher sees it, rather than counting it.
    if (!s.current.quick && !s.current[a]) return;
    if (s.status !== 'question_open' && t > s.closedAt + GRACE_MS) return;
    var prev = s.answers[card];
    if (prev && prev.t > t) return; // another scanner already reported something newer
    if (!prev || prev.a !== a) out.changed = true;
    s.answers[card] = { a: a, f: prev ? prev.f : t, t: t };
    out.accepted++;
  });
  return out;
}

function sessionView_(s, role, now) {
  var q = s.current;
  var view = {
    v: s.v, status: s.status, qIndex: s.qIndex, qCount: s.questions.length, quick: !!(q && q.quick),
    answered: Object.keys(s.answers).length, total: s.roster.length,
  };
  var revealed = s.status === 'revealed';

  if (role === 'present') {
    view.className = s.className;
    if (s.status === 'lobby') view.joinCode = s.joinCode;
    if (q) view.question = { text: q.text, A: q.A, B: q.B, C: q.C, D: q.D };
    if (revealed) {
      view.counts = counts_(s.answers);
      view.correct = q.correct || '';
    }
    return view;
  }

  if (role === 'scan') {
    view.qKey = questionKey_(s);
    view.cards = s.roster.map(function (r) { return r.c; });
    view.answeredCards = Object.keys(s.answers).map(Number);
    view.questionText = q ? q.text : '';
    view.isLast = s.qIndex >= s.questions.length - 1;
    return view;
  }

  // control
  var answers = {};
  Object.keys(s.answers).forEach(function (card) { answers[card] = s.answers[card].a; });
  view.sessionId = s.id;
  view.className = s.className;
  view.setTitle = s.setTitle;
  view.joinCode = s.joinCode;
  view.presentToken = s.presentToken;
  view.questions = s.questions.map(function (x, i) { return { index: i, text: x.text }; });
  view.question = q ? { id: q.id, index: q.index, text: q.text, A: q.A, B: q.B, C: q.C, D: q.D, correct: q.correct, quick: !!q.quick } : null;
  view.roster = s.roster.map(function (r) { return { card: r.c, name: r.n }; });
  view.answers = answers;
  view.counts = counts_(s.answers);
  view.scanners = Object.keys(s.scanners).map(function (id) { return { label: s.scanners[id].label, agoMs: now - s.scanners[id].seen }; });
  view.history = s.history.map(function (h) {
    var answered = 0;
    var right = 0;
    for (var i = 0; i < h.ans.length; i++) {
      if (h.ans.charAt(i) !== '-') answered++;
      if (h.correct && h.ans.charAt(i) === h.correct) right++;
    }
    return { id: h.id, index: h.index, quick: h.quick, correct: h.correct, answered: answered, right: right };
  });
  view.isLast = s.qIndex >= s.questions.length - 1;
  return view;
}

/**
 * Compact results for the Sessions row: per question (with its text, so reports survive later
 * edits to the set) and each student's answer string, one character per question asked.
 */
function sessionSummary_(s) {
  var students = {};
  s.roster.forEach(function (r) {
    students[r.k] = s.history.map(function (h) { return h.ans.charAt(r.c - 1); }).join('');
  });
  var byId = {};
  s.questions.forEach(function (q) { byId[q.id] = q; });
  return {
    v: 2,
    total: s.roster.length,
    questions: s.history.map(function (h) {
      var counts = { A: 0, B: 0, C: 0, D: 0 };
      var answered = 0;
      for (var i = 0; i < h.ans.length; i++) {
        var a = h.ans.charAt(i);
        if (a !== '-') { counts[a]++; answered++; }
      }
      var q = byId[h.id] || {};
      return {
        id: h.id, index: h.index, quick: h.quick, correct: h.correct, counts: counts, answered: answered, right: h.correct ? counts[h.correct] : null,
        text: clip_(q.text, 300), choices: { A: clip_(q.A, 120), B: clip_(q.B, 120), C: clip_(q.C, 120), D: clip_(q.D, 120) },
      };
    }),
    students: students,
  };
}

/* ============ durable checkpoints ============ */
// CacheService can evict a live session, and its 6-hour lifetime can run out, in the middle of a
// class. So every command also writes a compact checkpoint to Script Properties (which last), and
// if the cache copy is gone, the next request rebuilds the session from it plus the set and the
// roster. Only answers to a question that is still open can be lost. Checkpoints are split into
// chunks (a property value holds at most 9 KB), removed when a session ends, and a checkpoint
// older than CHECKPOINT_MAX_AGE_MS is finished off as an ended session instead of resumed.

var CHECKPOINT_MAX_AGE_MS = 12 * 3600 * 1000;
var CHECKPOINT_CHUNK = 2500; // characters; even 3-byte characters stay under 9 KB per value
var CHECKPOINT_FIELDS = ['v', 'id', 'teacher', 'classId', 'className', 'setId', 'setTitle', 'joinCode', 'scanToken', 'presentToken', 'status',
  'qIndex', 'current', 'quickCount', 'answers', 'openedAt', 'closedAt', 'persisted', 'historySlot', 'history', 'startedAt', 'endedAt'];

function writeCheckpoint_(s) {
  var ck = {};
  CHECKPOINT_FIELDS.forEach(function (k) { ck[k] = s[k]; });
  var json = JSON.stringify(ck);
  var props = PropertiesService.getScriptProperties();
  var base = 'ckpt:' + s.id;
  var old = JSON.parse(props.getProperty(base) || '{"n":0}');
  var values = {};
  var n = Math.ceil(json.length / CHECKPOINT_CHUNK);
  for (var i = 0; i < n; i++) values[base + ':' + i] = json.slice(i * CHECKPOINT_CHUNK, (i + 1) * CHECKPOINT_CHUNK);
  values[base] = JSON.stringify({ n: n, at: Date.now() });
  props.setProperties(values);
  for (var j = n; j < old.n; j++) props.deleteProperty(base + ':' + j);
}

function readCheckpoint_(id) {
  var props = PropertiesService.getScriptProperties();
  var meta = props.getProperty('ckpt:' + id);
  if (!meta) return null;
  var m = JSON.parse(meta);
  var parts = [];
  for (var i = 0; i < m.n; i++) parts.push(props.getProperty('ckpt:' + id + ':' + i) || '');
  try {
    var ck = JSON.parse(parts.join(''));
    ck.checkpointAt = m.at;
    return ck;
  } catch (e) {
    return null;
  }
}

function deleteCheckpoint_(id) {
  var props = PropertiesService.getScriptProperties();
  var meta = props.getProperty('ckpt:' + id);
  if (!meta) return;
  for (var i = 0; i < JSON.parse(meta).n; i++) props.deleteProperty('ckpt:' + id + ':' + i);
  props.deleteProperty('ckpt:' + id);
}

/** Drop checkpoints of sessions abandoned for two days (their Sessions rows show as expired). */
function pruneCheckpoints_() {
  var props = PropertiesService.getScriptProperties();
  var all = props.getProperties();
  Object.keys(all).forEach(function (k) {
    var m = /^ckpt:([^:]+)$/.exec(k);
    if (!m) return;
    try { if (Date.now() - JSON.parse(all[k]).at > 4 * CHECKPOINT_MAX_AGE_MS) deleteCheckpoint_(m[1]); } catch (e) { deleteCheckpoint_(m[1]); }
  });
}

/** Rebuild a session from its checkpoint. Call under the script lock. */
function restoreState_(id) {
  var cached = CacheService.getScriptCache().get('sess:' + id);
  if (cached) return JSON.parse(cached); // another request restored it first
  var ck = readCheckpoint_(id);
  if (!ck) throw apiError_('SESSION_NOT_FOUND', 'This session is no longer available.');
  var s = {};
  CHECKPOINT_FIELDS.forEach(function (k) { s[k] = ck[k]; });
  s.questions = ck.setId ? setQuestions_(ck.setId).map(function (q) { return { id: q.questionId, text: q.text, A: q.A, B: q.B, C: q.C, D: q.D, correct: q.correct }; }) : [];
  s.roster = studentRows_(ck.classId)
    .filter(function (st) { return st.active === 'true' && Number(st.cardNumber); })
    .map(function (st) { return { c: Number(st.cardNumber), k: st.studentKey, n: st.displayName + (st.lastInitial ? ' ' + st.lastInitial + '.' : '') }; })
    .sort(function (a, b) { return a.c - b.c; });
  s.scanners = {};
  s.v = (s.v || 0) + 1; // every client refreshes
  if (s.status !== 'ended' && Date.now() - ck.checkpointAt > CHECKPOINT_MAX_AGE_MS) {
    // Abandoned (left open overnight): finish it off rather than resume it.
    var out = sessionCommand_(s, 'control', 'end', {}, Date.now());
    persistSession_(s, out);
    deleteCheckpoint_(id);
  } else if (s.status !== 'ended') {
    var cache = CacheService.getScriptCache();
    if (!cache.get('join:' + s.joinCode)) cache.put('join:' + s.joinCode, s.id, SESSION_TTL_S);
  }
  saveState_(s);
  return s;
}

/* ============ cache + Sheets I/O ============ */

/** The live state of a session. Pass locked=true when the caller already holds the script lock. */
function loadState_(id, locked) {
  id = str_(id);
  var raw = CacheService.getScriptCache().get('sess:' + id);
  if (raw) return JSON.parse(raw);
  return locked ? restoreState_(id) : withLock_(function () { return restoreState_(id); });
}

function saveState_(s) {
  CacheService.getScriptCache().put('sess:' + s.id, JSON.stringify(s), SESSION_TTL_S);
}

function sessionRole_(s, msg) {
  if (msg.deviceToken) {
    if (msg.deviceToken === s.scanToken) return 'scan';
    if (msg.deviceToken === s.presentToken) return 'present';
    throw apiError_('FORBIDDEN', 'This device is no longer part of the session. Join again with the code.');
  }
  var teacher = requireTeacher_(msg);
  if (teacher.email !== s.teacher) throw apiError_('FORBIDDEN', 'This is another teacher\'s session.');
  return 'control';
}

/** Call under the script lock. */
function reserveJoinCode_(sessionId) {
  var cache = CacheService.getScriptCache();
  for (var tries = 0; tries < 50; tries++) {
    var code = '';
    for (var i = 0; i < 4; i++) code += JOIN_ALPHABET.charAt(Math.floor(Math.random() * JOIN_ALPHABET.length));
    if (!cache.get('join:' + code)) {
      cache.put('join:' + code, sessionId, SESSION_TTL_S);
      return code;
    }
  }
  throw apiError_('BUSY', 'Could not make a join code. Please try again.');
}

function startSession_(teacher, msg) {
  var cls = getClass_(teacher, { classId: msg.classId });
  var roster = cls.students
    .filter(function (st) { return st.active && st.cardNumber; })
    .map(function (st) { return { c: st.cardNumber, k: st.studentKey, n: st.displayName + (st.lastInitial ? ' ' + st.lastInitial + '.' : '') }; })
    .sort(function (a, b) { return a.c - b.c; });
  if (!roster.length) throw apiError_('BAD_REQUEST', 'This class has no students with card numbers yet.');
  var questions = [];
  var setTitle = '';
  if (msg.setId) {
    var set = getSet_(teacher, { setId: msg.setId });
    setTitle = set.set.title;
    questions = set.questions.map(function (q) { return { id: q.questionId, text: q.text, A: q.A, B: q.B, C: q.C, D: q.D, correct: q.correct }; });
  }
  pruneCheckpoints_();
  var sessionId = newId_('S');
  var state = withLock_(function () {
    var s = newSessionState_({
      sessionId: sessionId, teacherEmail: teacher.email, classId: cls.class.classId, className: cls.class.name + (cls.class.period ? ' · Period ' + cls.class.period : ''),
      setId: msg.setId || '', setTitle: setTitle, joinCode: reserveJoinCode_(sessionId), scanToken: newToken_(), presentToken: newToken_(),
      questions: questions, roster: roster, now: Date.now(),
    });
    saveState_(s);
    writeCheckpoint_(s);
    return s;
  });
  insertRows_('Sessions', [{
    sessionId: sessionId, classId: cls.class.classId, setId: msg.setId || '', teacherEmail: teacher.email,
    startedAt: nowIso_(), endedAt: '', status: 'live', joinCode: state.joinCode, summaryJSON: '',
  }]);
  return { ok: true, sessionId: sessionId, joinCode: state.joinCode };
}

function join_(msg) {
  var code = str_(msg.code).toUpperCase().replace(/[^A-Z]/g, '');
  var role = msg.role === 'present' ? 'present' : 'scan';
  var sessionId = code.length === 4 && CacheService.getScriptCache().get('join:' + code);
  if (!sessionId) {
    Utilities.sleep(400); // slow down guessing
    throw apiError_('BAD_CODE', 'No session has that code. Check the code on the teacher\'s screen.');
  }
  var s = loadState_(sessionId);
  if (s.status === 'ended') throw apiError_('SESSION_ENDED', 'That session has ended.');
  return { ok: true, sessionId: s.id, role: role, deviceToken: role === 'present' ? s.presentToken : s.scanToken, className: s.className };
}

function poll_(msg) {
  var s = loadState_(msg.sessionId);
  var role = sessionRole_(s, msg);
  if (Number(msg.since) === s.v) return { ok: true, unchanged: true, v: s.v };
  return { ok: true, view: sessionView_(s, role, Date.now()) };
}

function command_(msg) {
  var r = withLock_(function () {
    var s = loadState_(msg.sessionId, true);
    var role = sessionRole_(s, msg);
    var out = sessionCommand_(s, role, str_(msg.cmd), msg.args, Date.now());
    if (out.changed) {
      s.v++;
      saveState_(s);
      if (!out.ended) writeCheckpoint_(s);
    }
    if (out.ended) CacheService.getScriptCache().remove('join:' + s.joinCode);
    return { s: s, role: role, out: out };
  });
  var warning = persistSession_(r.s, r.out);
  if (r.out.ended) deleteCheckpoint_(r.s.id);
  var res = { ok: true, view: sessionView_(r.s, r.role, Date.now()), note: r.out.note };
  if (warning) res.warning = warning;
  return res;
}

function observe_(msg) {
  var now = Date.now();
  var sentAt = Number(msg.sentAt) || now;
  var obs = (Array.isArray(msg.obs) ? msg.obs : []).slice(0, 80).filter(function (o) {
    return Number(o.t) <= sentAt + 1000 && Number(o.t) >= sentAt - 120000; // sane relative to the batch
  });
  return withLock_(function () {
    var s = loadState_(msg.sessionId, true);
    if (sessionRole_(s, msg) !== 'scan') throw apiError_('FORBIDDEN', 'Only scanners send observations.');
    var out = sessionObserve_(s, clip_(msg.deviceId, 40), msg.deviceLabel, str_(msg.qKey), obs, now - sentAt, now);
    if (out.changed) {
      s.v++;
      saveState_(s);
    }
    return { ok: true, accepted: out.accepted, v: s.v, qKey: questionKey_(s), status: s.status };
  });
}

/** Write finished questions (and the session summary at the end) to Sheets. Returns a warning or ''. */
function persistSession_(s, out) {
  var keyFor = {};
  s.roster.forEach(function (r) { keyFor[r.c] = r.k; });
  var iso = function (ms) { return ms ? new Date(ms).toISOString() : ''; };
  try {
    var rows = [];
    out.persist.forEach(function (rec) {
      Object.keys(rec.answers).forEach(function (card) {
        var a = rec.answers[card];
        rows.push({
          sessionId: s.id, questionId: rec.question.id, cardNumber: card, studentKey: keyFor[card] || '', answer: a.a,
          correct: rec.question.correct ? String(a.a === rec.question.correct) : '', firstSeenAt: iso(a.f), finalAt: iso(a.t),
        });
      });
    });
    appendResponses_(rows);
    if (out.ended) {
      var row = readTable_('Sessions').filter(function (r) { return r.sessionId === s.id; })[0];
      if (row) {
        row.endedAt = iso(s.endedAt);
        row.status = 'ended';
        row.summaryJSON = JSON.stringify(sessionSummary_(s));
        updateRow_('Sessions', row);
      }
    }
    return '';
  } catch (err) {
    logError_('persistSession', 'PERSIST_FAILED', err && err.stack ? err.stack : err, s.teacher);
    return 'Results could not be saved to Sheets just now. They are still in the live session.';
  }
}

function listSessions_(teacher) {
  var classes = {};
  readTable_('Classes').forEach(function (c) { classes[c.classId] = c.name + (c.period ? ' · Period ' + c.period : ''); });
  var sets = {};
  readTable_('QuestionSets').forEach(function (q) { sets[q.setId] = q.title; });
  var cache = CacheService.getScriptCache();
  var mine = readTable_('Sessions')
    .filter(function (r) { return r.teacherEmail === teacher.email; })
    .sort(function (a, b) { return b.startedAt.localeCompare(a.startedAt); })
    .slice(0, 25);
  return {
    ok: true,
    sessions: mine.map(function (r) {
      var live = r.status === 'live' && !!cache.get('sess:' + r.sessionId);
      var questions = 0;
      try { questions = r.summaryJSON ? JSON.parse(r.summaryJSON).questions.length : 0; } catch (e) { questions = 0; }
      return {
        sessionId: r.sessionId, className: classes[r.classId] || '', setTitle: sets[r.setId] || (r.setId ? '(deleted set)' : 'Quick questions'),
        startedAt: r.startedAt, endedAt: r.endedAt, status: live ? 'live' : r.status === 'live' ? 'expired' : r.status, questions: questions,
      };
    }),
  };
}
