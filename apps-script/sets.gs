/**
 * Hands Up: question sets.
 *
 * A set is private to its owner unless shared with the district, in which case other teachers can
 * view it and duplicate it into their own sets (read-only for them). Saving a set rewrites its
 * question rows under the script lock; question IDs sent back by the editor are kept, so reports
 * can follow a question across edits.
 */

var MAX_QUESTIONS = 100;

function setSummary_(s, counts, teacher) {
  return {
    setId: s.setId, title: s.title, tags: s.tags, shared: s.shared, updatedAt: s.updatedAt,
    questions: counts[s.setId] || 0, mine: s.ownerEmail === teacher.email, owner: s.ownerEmail,
  };
}

function listSets_(teacher) {
  var counts = {};
  readTable_('Questions').forEach(function (q) { counts[q.setId] = (counts[q.setId] || 0) + 1; });
  var sets = readTable_('QuestionSets').filter(function (s) { return s.ownerEmail === teacher.email || s.shared === 'district'; });
  sets.sort(function (a, b) { return b.updatedAt.localeCompare(a.updatedAt); });
  return { ok: true, sets: sets.map(function (s) { return setSummary_(s, counts, teacher); }) };
}

function readableSet_(teacher, setId) {
  var s = readTable_('QuestionSets').filter(function (r) { return r.setId === setId; })[0];
  if (!s || (s.ownerEmail !== teacher.email && s.shared !== 'district')) throw apiError_('NOT_FOUND', 'That question set was not found.');
  return s;
}

function setQuestions_(setId) {
  return readTable_('Questions')
    .filter(function (q) { return q.setId === setId; })
    .sort(function (a, b) { return Number(a.order) - Number(b.order); })
    .map(function (q) {
      return { questionId: q.questionId, text: q.text, A: q.A, B: q.B, C: q.C, D: q.D, correct: q.correct, tag: q.tag, notes: q.notes };
    });
}

function getSet_(teacher, msg) {
  var s = readableSet_(teacher, msg.setId);
  return {
    ok: true,
    set: { setId: s.setId, title: s.title, tags: s.tags, shared: s.shared, mine: s.ownerEmail === teacher.email, owner: s.ownerEmail, updatedAt: s.updatedAt },
    questions: setQuestions_(s.setId),
  };
}

function cleanQuestion_(q, i) {
  var out = {
    questionId: /^q[0-9a-f]{14}$/.test(str_(q.questionId)) ? q.questionId : newId_('q'),
    text: clip_(q.text, 1000), A: clip_(q.A, 300), B: clip_(q.B, 300), C: clip_(q.C, 300), D: clip_(q.D, 300),
    correct: str_(q.correct).toUpperCase(), tag: clip_(q.tag, 100), notes: clip_(q.notes, 500),
  };
  var n = i + 1;
  if (!out.text) throw apiError_('BAD_REQUEST', 'Question ' + n + ' has no text.');
  if (!out.A || !out.B) throw apiError_('BAD_REQUEST', 'Question ' + n + ' needs at least choices A and B.');
  if (!out.C && out.D) throw apiError_('BAD_REQUEST', 'Question ' + n + ' has a D choice but no C.');
  if (out.correct && !/^[ABCD]$/.test(out.correct)) throw apiError_('BAD_REQUEST', 'Question ' + n + ': the correct answer must be A, B, C or D.');
  if (out.correct && !out[out.correct]) throw apiError_('BAD_REQUEST', 'Question ' + n + ': the correct answer ' + out.correct + ' is blank.');
  return out;
}

function saveSet_(teacher, msg) {
  var meta = msg.set || {};
  var title = clip_(meta.title, 120);
  if (!title) throw apiError_('BAD_REQUEST', 'Give the set a title.');
  var questions = (Array.isArray(msg.questions) ? msg.questions : []).map(cleanQuestion_);
  if (questions.length > MAX_QUESTIONS) throw apiError_('TOO_MANY', 'A set can have up to ' + MAX_QUESTIONS + ' questions.');
  var shared = meta.shared === 'district' ? 'district' : 'private';
  var tags = clip_(meta.tags, 200);

  var setId = withLock_(function () {
    var existing = meta.setId ? readTable_('QuestionSets').filter(function (r) { return r.setId === meta.setId; })[0] : null;
    if (meta.setId && (!existing || existing.ownerEmail !== teacher.email)) throw apiError_('FORBIDDEN', 'Only the owner can change this set. Duplicate it to make your own copy.');
    var id = existing ? existing.setId : newId_('Q');
    // Keep a question ID only if it already belongs to this set (and only once).
    var own = {};
    if (existing) readTable_('Questions').forEach(function (q) { if (q.setId === id) own[q.questionId] = true; });
    questions.forEach(function (q) {
      if (!own[q.questionId]) q.questionId = newId_('q');
      own[q.questionId] = false;
    });
    if (existing) {
      existing.title = title;
      existing.tags = tags;
      existing.shared = shared;
      existing.updatedAt = nowIso_();
      updateRow_('QuestionSets', existing);
      deleteWhere_('Questions', 'setId', id);
    } else {
      insertRows_('QuestionSets', [{ setId: id, ownerEmail: teacher.email, title: title, tags: tags, createdAt: nowIso_(), updatedAt: nowIso_(), shared: shared }]);
    }
    insertRows_('Questions', questions.map(function (q, i) {
      return { questionId: q.questionId, setId: id, order: i + 1, text: q.text, A: q.A, B: q.B, C: q.C, D: q.D, correct: q.correct, imageFileId: '', tag: q.tag, notes: q.notes };
    }));
    return id;
  });
  return getSet_(teacher, { setId: setId });
}

function duplicateSet_(teacher, msg) {
  var src = getSet_(teacher, msg);
  return saveSet_(teacher, {
    set: { title: src.set.title + ' (copy)', tags: src.set.tags, shared: 'private' },
    questions: src.questions.map(function (q) { var c = {}; Object.keys(q).forEach(function (k) { c[k] = q[k]; }); c.questionId = ''; return c; }),
  });
}

function deleteSet_(teacher, msg) {
  withLock_(function () {
    var s = readTable_('QuestionSets').filter(function (r) { return r.setId === msg.setId; })[0];
    if (!s || s.ownerEmail !== teacher.email) throw apiError_('NOT_FOUND', 'That question set was not found.');
    deleteWhere_('Questions', 'setId', s.setId);
    deleteWhere_('QuestionSets', 'setId', s.setId);
  });
  return { ok: true };
}
