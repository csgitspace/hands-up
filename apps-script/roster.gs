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

/** The sections this teacher teaches, with student counts. Cached 10 minutes per teacher. */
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
  cache.put(key, JSON.stringify(list), SECTIONS_CACHE_S);
  return list;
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
