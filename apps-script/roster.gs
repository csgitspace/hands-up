/**
 * Hands Up: read-only access to the Roster Sync master Sheet (Script Property ROSTER_SHEET_ID),
 * which the eSchool Roster Sync script rewrites nightly. Columns are looked up by header name;
 * if the sheet changes, the error lists the columns it actually found.
 */

var ROSTER_COLUMNS = {
  studentId: 'StudentID', first: 'First', last: 'Last', classCode: 'ClassCode', title: 'ClassTitle',
  period: 'Period', room: 'Room', school: 'School', teacherEmails: 'TeacherEmail(s)', classId: 'ClassID',
};
var STAFF_CACHE_S = 21600;
var SECTIONS_CACHE_S = 600;

function rosterTab_(name, columns) {
  var sh = spreadsheet_(requireProp_('ROSTER_SHEET_ID')).getSheetByName(name);
  if (!sh) throw apiError_('ROSTER_UNAVAILABLE', 'The roster sheet has no "' + name + '" tab.');
  var values = sh.getDataRange().getValues();
  var header = (values.shift() || []).map(function (h) { return String(h).trim(); });
  var idx = {};
  Object.keys(columns).forEach(function (k) {
    idx[k] = header.indexOf(columns[k]);
    if (idx[k] < 0) {
      throw apiError_('ROSTER_UNAVAILABLE', 'The roster "' + name + '" tab has no "' + columns[k] + '" column. Columns found: ' + header.join(', '));
    }
  });
  return { rows: values, idx: idx };
}

/** Lower-cased staff emails from the Staff tab, as a {email: 1} map. Cached 6 hours. */
function staffEmails_() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('staff:v1');
  if (hit) return JSON.parse(hit);
  var t = rosterTab_('Staff', { email: 'Email' });
  var map = {};
  t.rows.forEach(function (r) {
    var e = str_(r[t.idx.email]).toLowerCase();
    if (e) map[e] = 1;
  });
  cache.put('staff:v1', JSON.stringify(map), STAFF_CACHE_S);
  return map;
}

function teachesRow_(t, r, email) {
  return str_(r[t.idx.teacherEmails]).toLowerCase().split(/[;,]/).map(str_).indexOf(email) >= 0;
}

/**
 * The sections this teacher teaches, with student counts. Cached 10 minutes per teacher; an empty
 * result is not cached, so a fixed roster shows up right away.
 */
function teacherSections_(email) {
  var cache = CacheService.getScriptCache();
  var key = 'sections:' + digest_(email);
  var hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  var t = rosterTab_('Roster', ROSTER_COLUMNS);
  var byClass = {};
  t.rows.forEach(function (r) {
    if (!teachesRow_(t, r, email)) return;
    var id = str_(r[t.idx.classId]);
    if (!byClass[id]) {
      byClass[id] = {
        sectionKey: id, classCode: str_(r[t.idx.classCode]), title: str_(r[t.idx.title]),
        period: str_(r[t.idx.period]), room: str_(r[t.idx.room]), school: str_(r[t.idx.school]), students: 0,
      };
    }
    byClass[id].students++;
  });
  var list = Object.keys(byClass).map(function (k) { return byClass[k]; }).sort(function (a, b) {
    return a.period.localeCompare(b.period, undefined, { numeric: true }) || a.title.localeCompare(b.title);
  });
  if (list.length) cache.put(key, JSON.stringify(list), SECTIONS_CACHE_S);
  return list;
}

/** The newest row of Roster Sync's "Sync Status" tab: {started, finished, result}, or null. */
function lastRosterSync_() {
  try {
    var sh = spreadsheet_(requireProp_('ROSTER_SHEET_ID')).getSheetByName('Sync Status');
    if (!sh || sh.getLastRow() < 2) return null;
    var r = sh.getRange(2, 1, 1, 3).getValues()[0];
    var when = function (v) { return v instanceof Date ? v.toISOString() : str_(v); };
    return { started: when(r[0]), finished: when(r[1]), result: str_(r[2]) };
  } catch (e) {
    return null;
  }
}

/**
 * Why a teacher does or doesn't see roster sections. For the technology office: run it from the
 * Apps Script editor (see checkTeacherRoster in local-setup.gs). Reports counts, section titles and
 * teacher emails only, never student names.
 */
function rosterCheck_(email) {
  email = str_(email).toLowerCase();
  var localPart = email.split('@')[0];
  var out = {
    email: email,
    lastSync: lastRosterSync_(),
    admin: listProp_('ADMIN_EMAILS').indexOf(email) >= 0,
    allowList: listProp_('TEACHER_ALLOWLIST').indexOf(email) >= 0,
  };

  var staff = rosterTab_('Staff', { email: 'Email', username: 'Username', first: 'First', last: 'Last', role: 'Role' });
  var sRow = null;
  var similar = [];
  staff.rows.forEach(function (r) {
    var e = str_(r[staff.idx.email]).toLowerCase();
    if (e === email) sRow = r;
    else if (localPart && (e.indexOf(localPart) >= 0 || str_(r[staff.idx.username]).toLowerCase() === localPart)) similar.push(e || '(blank email)');
  });
  out.staff = {
    onStaffTab: !!sRow,
    name: sRow ? str_(sRow[staff.idx.first]) + ' ' + str_(sRow[staff.idx.last]) : '',
    role: sRow ? str_(sRow[staff.idx.role]) : '',
    similarEmails: similar.slice(0, 5),
  };

  var cols = {};
  Object.keys(ROSTER_COLUMNS).forEach(function (k) { cols[k] = ROSTER_COLUMNS[k]; });
  cols.teacherNames = 'Teacher(s)';
  var t = rosterTab_('Roster', cols);
  var nameKey = sRow ? (str_(sRow[staff.idx.last]) + ', ' + str_(sRow[staff.idx.first])).toLowerCase() : '';
  var mine = {};
  var byName = {}; // sections that list this teacher by name, keyed by the email(s) they carry
  var blankEmailRows = 0;
  t.rows.forEach(function (r) {
    var emails = str_(r[t.idx.teacherEmails]);
    if (!emails.replace(/[;,\s]/g, '')) blankEmailRows++;
    var title = str_(r[t.idx.title]) + (str_(r[t.idx.period]) ? ' (period ' + str_(r[t.idx.period]) + ')' : '');
    if (teachesRow_(t, r, email)) mine[title] = (mine[title] || 0) + 1;
    else if (nameKey && str_(r[t.idx.teacherNames]).toLowerCase().indexOf(nameKey) >= 0) {
      var k = emails || '(blank)';
      byName[k] = byName[k] || {};
      byName[k][title] = true;
    }
  });
  out.roster = {
    studentRows: t.rows.length,
    rowsWithBlankTeacherEmail: blankEmailRows,
    sectionsForThisEmail: Object.keys(mine).map(function (k) { return k + ': ' + mine[k] + ' students'; }),
    sectionsListingThisNameWithOtherEmail: Object.keys(byName).map(function (k) { return k + ' -> ' + Object.keys(byName[k]).join(', '); }),
  };

  var sync = out.lastSync ? ' The roster last synced ' + (out.lastSync.finished || out.lastSync.started) + ' (' + out.lastSync.result + ').' : '';
  if (!out.staff.onStaffTab && !out.admin && !out.allowList) {
    out.verdict = 'Not on the Staff tab, the allow-list or the admin list, so sign-in is refused.' + (similar.length ? ' Similar staff emails: ' + similar.slice(0, 5).join(', ') + '.' : '');
  } else if (out.roster.sectionsForThisEmail.length) {
    out.verdict = 'The roster lists ' + out.roster.sectionsForThisEmail.length + ' section(s) for this email, so Hands Up should show them.';
  } else if (out.roster.sectionsListingThisNameWithOtherEmail.length) {
    out.verdict = 'Sections list this teacher by name but under a different (or blank) email, so eSchoolData\'s email for them does not match their Google account. Fix the email in eSchoolData; the next nightly sync picks it up.';
  } else if (out.staff.onStaffTab) {
    out.verdict = 'On the Staff tab, but no student rows list this teacher. Either their sections have no enrolled students yet, or they were assigned after the last sync.' + sync;
  } else {
    out.verdict = 'Not in eSchoolData (signed in through the ' + (out.admin ? 'admin list' : 'allow-list') + '), so there are no roster sections. Use "Paste a class list" instead.';
  }
  return out;
}

/** Students in one of this teacher's sections, sorted by last then first name. */
function sectionStudents_(email, sectionKey) {
  var t = rosterTab_('Roster', ROSTER_COLUMNS);
  var section = null;
  var students = [];
  t.rows.forEach(function (r) {
    if (str_(r[t.idx.classId]) !== sectionKey) return;
    if (!teachesRow_(t, r, email)) return;
    section = section || { sectionKey: sectionKey, title: str_(r[t.idx.title]), period: str_(r[t.idx.period]) };
    students.push({ studentKey: str_(r[t.idx.studentId]), first: str_(r[t.idx.first]), last: str_(r[t.idx.last]) });
  });
  if (!section) throw apiError_('NOT_FOUND', 'That section is not on your roster.');
  students.sort(function (a, b) { return a.last.localeCompare(b.last) || a.first.localeCompare(b.first); });
  return { section: section, students: students };
}
