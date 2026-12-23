/**
 * Hands Up: admin overview (role 'admin' only). Aggregates, never student names: usage by teacher
 * and by week, cards that are rarely read (by class and card number), recent errors, and the
 * roster check that explains why a teacher has no sections.
 */

var ADMIN_WEEKS = 12;

function requireAdmin_(teacher) {
  if (teacher.role !== 'admin') throw apiError_('FORBIDDEN', 'Only Hands Up admins can see this.');
}

/** Monday (script time zone) of the week containing d, as YYYY-MM-DD. */
function weekOf_(d) {
  var m = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
  var p = function (n) { return (n < 10 ? '0' : '') + n; };
  return m.getFullYear() + '-' + p(m.getMonth() + 1) + '-' + p(m.getDate());
}

function adminOverview_(teacher) {
  requireAdmin_(teacher);
  var now = new Date();
  var thisWeek = weekOf_(now);
  var monthAgo = new Date(now.getTime() - 30 * 86400000).toISOString();
  var names = {};
  readTable_('Teachers').forEach(function (t) { names[t.email] = t.name; });
  var classes = {};
  readTable_('Classes').forEach(function (c) { classes[c.classId] = c; });

  // Week buckets, oldest first
  var weeks = [];
  var weekIndex = {};
  for (var w = ADMIN_WEEKS - 1; w >= 0; w--) {
    var key = weekOf_(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7 * w));
    weekIndex[key] = weeks.length;
    weeks.push({ week: key, sessions: 0, questions: 0, participationSum: 0, participationN: 0 });
  }

  var byTeacher = {};
  var byClass = {};
  var totals = { sessionsThisWeek: 0, questionsThisWeek: 0, participationSum: 0, participationN: 0, activeTeachers: {} };
  readTable_('Sessions').forEach(function (r) {
    var summary = parseSummary_(r);
    var t = summary ? summaryTotals_(summary) : { questions: 0, participationPct: null };
    var who = byTeacher[r.teacherEmail] || (byTeacher[r.teacherEmail] = { email: r.teacherEmail, name: names[r.teacherEmail] || r.teacherEmail, sessions: 0, sessions30: 0, questions: 0, participationSum: 0, participationN: 0, lastSession: '' });
    who.sessions++;
    who.questions += t.questions;
    if (t.participationPct !== null) { who.participationSum += t.participationPct; who.participationN++; }
    if (r.startedAt > who.lastSession) who.lastSession = r.startedAt;
    if (r.startedAt >= monthAgo) {
      who.sessions30++;
      totals.activeTeachers[r.teacherEmail] = true;
      if (t.participationPct !== null) { totals.participationSum += t.participationPct; totals.participationN++; }
    }
    var wk = weekOf_(new Date(r.startedAt));
    if (weekIndex[wk] !== undefined) {
      var b = weeks[weekIndex[wk]];
      b.sessions++;
      b.questions += t.questions;
      if (t.participationPct !== null) { b.participationSum += t.participationPct; b.participationN++; }
    }
    if (wk === thisWeek) { totals.sessionsThisWeek++; totals.questionsThisWeek += t.questions; }
    if (summary) (byClass[r.classId] = byClass[r.classId] || []).push({ at: r.startedAt, summary: summary });
  });

  // Card health across every class, by class and card number only.
  var cards = [];
  Object.keys(byClass).forEach(function (classId) {
    var cls = classes[classId];
    if (!cls || cls.archived === 'true') return;
    var list = byClass[classId].sort(function (a, b) { return b.at.localeCompare(a.at); }).map(function (x) { return x.summary; });
    cardHealth_(list, studentsByKey_(classId)).forEach(function (c) {
      cards.push({ teacher: names[cls.teacherEmail] || cls.teacherEmail, className: cls.name + (cls.period ? ' · Period ' + cls.period : ''), card: c.card, asked: c.asked, read: c.read, pct: c.pct });
    });
  });

  var avg = function (sum, n) { return n ? Math.round((sum / n) * 10) / 10 : null; };
  var errors = readTable_('Errors').slice(-25).reverse().map(function (e) {
    return { timestamp: e.timestamp, action: e.action, code: e.code, message: e.message, actor: e.actor };
  });
  return {
    ok: true,
    totals: {
      activeTeachers30: Object.keys(totals.activeTeachers).length,
      sessionsThisWeek: totals.sessionsThisWeek,
      questionsThisWeek: totals.questionsThisWeek,
      participationPct30: avg(totals.participationSum, totals.participationN),
    },
    weeks: weeks.map(function (b) { return { week: b.week, sessions: b.sessions, questions: b.questions, participationPct: avg(b.participationSum, b.participationN) }; }),
    teachers: Object.keys(byTeacher).map(function (k) {
      var x = byTeacher[k];
      return { email: x.email, name: x.name, sessions: x.sessions, sessions30: x.sessions30, questions: x.questions, participationPct: avg(x.participationSum, x.participationN), lastSession: x.lastSession };
    }).sort(function (a, b) { return b.lastSession.localeCompare(a.lastSession); }),
    cardHealth: cards.sort(function (a, b) { return a.pct - b.pct; }).slice(0, 50),
    errors: errors,
  };
}

function adminRosterCheck_(teacher, msg) {
  requireAdmin_(teacher);
  if (!str_(msg.email)) throw apiError_('BAD_REQUEST', 'Enter a staff email.');
  return { ok: true, report: rosterCheck_(msg.email) };
}

/* ============ end-of-year retention ============ */
// Decision (2026-12-21): purge per-student response detail at the end of each school year and keep
// session summaries. A purge, for a past school year only: removes each session's per-student
// answer strings from its summary (per-question counts stay, so trends and item analysis survive),
// clears that year's Responses spreadsheet, and records the purge in Config.

function sessionYear_(row) {
  return row.startedAt ? schoolYear_(new Date(row.startedAt)) : '';
}

function retentionStatus_(teacher) {
  requireAdmin_(teacher);
  var current = schoolYear_();
  var years = {};
  var ensure = function (y) { return years[y] || (years[y] = { year: y, sessions: 0, withStudentDetail: 0, responseRows: 0, purgedAt: '' }); };
  readTable_('Sessions').forEach(function (r) {
    var y = sessionYear_(r);
    if (!y) return;
    var e = ensure(y);
    e.sessions++;
    var sum = parseSummary_(r);
    if (sum && sum.students && Object.keys(sum.students).length) e.withStudentDetail++;
  });
  readTable_('Config').forEach(function (c) {
    var m = /^responsesSheet:(.+)$/.exec(c.key);
    if (m) {
      try { ensure(m[1]).responseRows = Math.max(0, spreadsheet_(c.value).getSheetByName('Responses').getLastRow() - 1); } catch (e) { /* missing file */ }
    }
    var p = /^purged:(.+)$/.exec(c.key);
    if (p) ensure(p[1]).purgedAt = c.value;
  });
  return {
    ok: true,
    currentYear: current,
    years: Object.keys(years).sort().reverse().map(function (y) { var e = years[y]; e.current = y === current; return e; }),
  };
}

function retentionPurge_(teacher, msg) {
  requireAdmin_(teacher);
  var year = str_(msg.year);
  if (!/^\d{4}-\d{2}$/.test(year)) throw apiError_('BAD_REQUEST', 'Choose a school year.');
  if (year >= schoolYear_()) throw apiError_('BAD_REQUEST', 'Only a past school year can be purged.');
  if (str_(msg.confirm) !== 'DELETE ' + year) throw apiError_('BAD_REQUEST', 'Type DELETE ' + year + ' to confirm.');
  return withLock_(function () {
    // Sessions: strip per-student detail, one column write.
    var sh = sheet_('Sessions');
    var col = TABLES.Sessions.indexOf('summaryJSON') + 1;
    var rows = readTable_('Sessions');
    var sessions = 0;
    var column = rows.map(function (r) {
      if (sessionYear_(r) !== year) return [r.summaryJSON];
      var sum = parseSummary_(r);
      if (!sum || !sum.students || !Object.keys(sum.students).length) return [r.summaryJSON];
      sum.students = {};
      sum.purged = nowIso_();
      sessions++;
      return [JSON.stringify(sum)];
    });
    if (column.length) sh.getRange(2, col, column.length, 1).setNumberFormat('@').setValues(column);

    // Responses: clear that year's spreadsheet below the header.
    var cleared = 0;
    var id = getConfig_('responsesSheet:' + year);
    if (id) {
      var rs = spreadsheet_(id).getSheetByName('Responses');
      var last = rs.getLastRow();
      if (last > 1) { rs.deleteRows(2, last - 1); cleared = last - 1; }
    }
    setConfig_('purged:' + year, nowIso_());
    return { ok: true, year: year, sessions: sessions, responseRows: cleared };
  });
}
