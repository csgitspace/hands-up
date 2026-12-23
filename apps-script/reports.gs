/**
 * Hands Up: reports.
 *
 * Built from each session's summaryJSON (per-question counts and every student's answer string),
 * so they never scan the Responses spreadsheet except for the raw-responses CSV. Teachers see only
 * their own sessions and classes; the admin overview (admin.gs) shows aggregates without student
 * names.
 */

var CARD_HEALTH_SESSIONS = 5; // look back this many sessions
var CARD_HEALTH_MIN_ASKED = 5; // ...over at least this many questions
var CARD_HEALTH_RATE = 0.6; // flag a card read on fewer than 60% of them

function pct_(num, den) {
  return den ? Math.round((num / den) * 1000) / 10 : null;
}

function parseSummary_(row) {
  try { return row.summaryJSON ? JSON.parse(row.summaryJSON) : null; } catch (e) { return null; }
}

/** {studentKey: {name, card, active}} for a class, including students who have left. */
function studentsByKey_(classId) {
  var out = {};
  studentRows_(classId).forEach(function (s) {
    out[s.studentKey] = { name: s.displayName + (s.lastInitial ? ' ' + s.lastInitial + '.' : ''), card: Number(s.cardNumber) || null, active: s.active === 'true' };
  });
  return out;
}

/** Participation and correctness for one session summary. */
function summaryTotals_(summary) {
  var qs = summary.questions || [];
  var judgedAnswered = 0;
  var right = 0;
  var participation = 0;
  qs.forEach(function (q) {
    if (q.correct) { judgedAnswered += q.answered; right += q.right || 0; }
    participation += summary.total ? q.answered / summary.total : 0;
  });
  return { questions: qs.length, correctPct: pct_(right, judgedAnswered), participationPct: qs.length ? Math.round((participation / qs.length) * 1000) / 10 : null };
}

/**
 * The report for one session. Pure (unit tested): row is the Sessions row, summary its parsed
 * summaryJSON, students from studentsByKey_, questionText a fallback {questionId: question} for
 * sessions recorded before summaries carried the question text.
 */
function sessionReport_(row, summary, students, meta, questionText) {
  questionText = questionText || {};
  var qs = (summary.questions || []).map(function (q, i) {
    var fallback = questionText[q.id] || {};
    var text = q.text || fallback.text || (q.quick ? 'Quick question' : 'Question ' + (q.index + 1));
    var choices = q.choices && (q.choices.A || q.choices.B) ? q.choices : { A: fallback.A || '', B: fallback.B || '', C: fallback.C || '', D: fallback.D || '' };
    var topWrong = null;
    if (q.correct) {
      ['A', 'B', 'C', 'D'].forEach(function (L) {
        if (L !== q.correct && q.counts[L] && (!topWrong || q.counts[L] > topWrong.count)) topWrong = { letter: L, count: q.counts[L], text: choices[L] || '' };
      });
    }
    return {
      n: i + 1, id: q.id, quick: !!q.quick, text: text, choices: choices, correct: q.correct || '', counts: q.counts,
      answered: q.answered, right: q.right, pctCorrect: q.correct ? pct_(q.right || 0, q.answered) : null,
      participationPct: pct_(q.answered, summary.total), topWrong: topWrong,
    };
  });
  var studentRows = Object.keys(summary.students || {}).map(function (key) {
    var ans = summary.students[key];
    var who = students[key] || { name: '(removed student)', card: null };
    var answered = 0;
    var judged = 0;
    var right = 0;
    var letters = qs.map(function (q, i) {
      var a = ans.charAt(i);
      if (a && a !== '-') {
        answered++;
        if (q.correct) { judged++; if (a === q.correct) right++; }
        return a;
      }
      return '';
    });
    return { key: key, name: who.name, card: who.card, answers: letters, answered: answered, judged: judged, right: right, pct: pct_(right, judged) };
  }).sort(function (a, b) { return (a.card || 99) - (b.card || 99) || a.name.localeCompare(b.name); });
  var totals = summaryTotals_(summary);
  totals.students = summary.total;
  return {
    session: { sessionId: row.sessionId, classId: row.classId, className: meta.className, setTitle: meta.setTitle, startedAt: row.startedAt, endedAt: row.endedAt, status: row.status },
    totals: totals,
    questions: qs,
    students: studentRows,
    purged: summary.purged || '',
  };
}

function ownedSessionRow_(teacher, sessionId) {
  var row = readTable_('Sessions').filter(function (r) { return r.sessionId === sessionId; })[0];
  if (!row || row.teacherEmail !== teacher.email) throw apiError_('NOT_FOUND', 'That session was not found.');
  return row;
}

function sessionMeta_(row) {
  var cls = readTable_('Classes').filter(function (c) { return c.classId === row.classId; })[0];
  var set = row.setId ? readTable_('QuestionSets').filter(function (q) { return q.setId === row.setId; })[0] : null;
  return {
    className: cls ? cls.name + (cls.period ? ' · Period ' + cls.period : '') : '',
    setTitle: set ? set.title : row.setId ? '(deleted set)' : 'Quick questions',
  };
}

function getSessionReport_(teacher, msg) {
  var row = ownedSessionRow_(teacher, msg.sessionId);
  var summary = parseSummary_(row);
  if (!summary) throw apiError_('NOT_READY', row.status === 'live' ? 'This session is still running. Its report appears when it ends.' : 'This session has no saved results.');
  var fallback = {};
  if (summary.v !== 2 && row.setId) setQuestions_(row.setId).forEach(function (q) { fallback[q.questionId] = q; });
  return { ok: true, report: sessionReport_(row, summary, studentsByKey_(row.classId), sessionMeta_(row), fallback) };
}

/** Every saved response row for one session (the "long" CSV), with names and question numbers. */
function getSessionResponses_(teacher, msg) {
  var row = ownedSessionRow_(teacher, msg.sessionId);
  var summary = parseSummary_(row) || { questions: [] };
  var qNumber = {};
  summary.questions.forEach(function (q, i) { if (!qNumber[q.id]) qNumber[q.id] = i + 1; });
  var id = getConfig_('responsesSheet:' + schoolYear_(new Date(row.startedAt)));
  if (!id) return { ok: true, rows: [] };
  var sh = spreadsheet_(id).getSheetByName('Responses');
  var last = sh.getLastRow();
  if (last < 2) return { ok: true, rows: [] };
  var hits = sh.getRange(2, 1, last - 1, 1).createTextFinder(row.sessionId).matchEntireCell(true).findAll().map(function (r) { return r.getRow(); });
  if (!hits.length) return { ok: true, rows: [] };
  var first = Math.min.apply(null, hits);
  var lastHit = Math.max.apply(null, hits);
  var names = studentsByKey_(row.classId);
  // A reopened question is saved again; keep each student's latest answer per question.
  var latest = {};
  sh.getRange(first, 1, lastHit - first + 1, RESPONSES_COLUMNS.length).getValues()
    .filter(function (r) { return String(r[0]) === row.sessionId; })
    .forEach(function (r) {
      var k = String(r[1]) + '|' + String(r[2]);
      if (!latest[k] || String(r[7]) >= String(latest[k][7])) latest[k] = r;
    });
  var rows = Object.keys(latest).map(function (k) { return latest[k]; })
    .sort(function (a, b) { return (qNumber[String(a[1])] || 0) - (qNumber[String(b[1])] || 0) || Number(a[2]) - Number(b[2]); })
    .map(function (r) {
      var who = names[String(r[3])] || { name: '' };
      return { question: qNumber[String(r[1])] || '', questionId: String(r[1]), card: String(r[2]), student: who.name, answer: String(r[4]), correct: String(r[5]), firstSeenAt: String(r[6]), finalAt: String(r[7]) };
    });
  return { ok: true, rows: rows };
}

/**
 * Cards that were rarely read over a class's recent sessions: a damaged, glossy or missing card,
 * or a student who keeps forgetting to hold it up. summaries: newest first.
 */
function cardHealth_(summaries, students) {
  var asked = {};
  var read = {};
  summaries.slice(0, CARD_HEALTH_SESSIONS).forEach(function (sum) {
    Object.keys(sum.students || {}).forEach(function (key) {
      var ans = sum.students[key];
      asked[key] = (asked[key] || 0) + ans.length;
      read[key] = (read[key] || 0) + ans.replace(/-/g, '').length;
    });
  });
  return Object.keys(asked)
    .filter(function (key) { return students[key] && students[key].active && asked[key] >= CARD_HEALTH_MIN_ASKED && read[key] / asked[key] < CARD_HEALTH_RATE; })
    .map(function (key) { return { key: key, card: students[key].card, name: students[key].name, asked: asked[key], read: read[key], pct: pct_(read[key], asked[key]) }; })
    .sort(function (a, b) { return a.pct - b.pct; });
}

/** A class over time: one point per ended session, each student's overall record, and card health. */
function classReport_(teacher, msg) {
  var cls = ownedClass_(teacher, msg.classId);
  var setTitles = {};
  readTable_('QuestionSets').forEach(function (q) { setTitles[q.setId] = q.title; });
  var sessions = readTable_('Sessions')
    .filter(function (r) { return r.classId === cls.classId && r.teacherEmail === teacher.email; })
    .map(function (r) { return { row: r, summary: parseSummary_(r) }; })
    .filter(function (x) { return x.summary && x.summary.questions && x.summary.questions.length; })
    .sort(function (a, b) { return a.row.startedAt.localeCompare(b.row.startedAt); });
  var students = studentsByKey_(cls.classId);

  var trend = sessions.map(function (x) {
    var t = summaryTotals_(x.summary);
    return { sessionId: x.row.sessionId, startedAt: x.row.startedAt, setTitle: setTitles[x.row.setId] || (x.row.setId ? '(deleted set)' : 'Quick questions'), questions: t.questions, correctPct: t.correctPct, participationPct: t.participationPct };
  });

  var agg = {};
  sessions.forEach(function (x) {
    var qs = x.summary.questions;
    Object.keys(x.summary.students || {}).forEach(function (key) {
      var a = agg[key] || (agg[key] = { asked: 0, answered: 0, judged: 0, right: 0 });
      var ans = x.summary.students[key];
      qs.forEach(function (q, i) {
        var c = ans.charAt(i);
        a.asked++;
        if (c && c !== '-') {
          a.answered++;
          if (q.correct) { a.judged++; if (c === q.correct) a.right++; }
        }
      });
    });
  });
  var studentList = Object.keys(agg)
    .filter(function (key) { return students[key] && students[key].active; })
    .map(function (key) {
      var a = agg[key];
      return { key: key, name: students[key].name, card: students[key].card, asked: a.asked, answered: a.answered, pct: pct_(a.right, a.judged), participationPct: pct_(a.answered, a.asked) };
    })
    .sort(function (a, b) { return (a.pct === null) - (b.pct === null) || a.pct - b.pct || a.card - b.card; });

  return {
    ok: true,
    trend: trend,
    students: studentList,
    cardHealth: cardHealth_(sessions.slice().reverse().map(function (x) { return x.summary; }), students),
  };
}
