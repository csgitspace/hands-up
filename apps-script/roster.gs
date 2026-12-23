/**
 * Hands Up: read-only access to the Roster Sync master Sheet (Script Property ROSTER_SHEET_ID),
 * which the eSchool Roster Sync script rewrites nightly. Columns are looked up by header name;
 * if the sheet changes, the error lists the columns it actually found.
 *
 * Which classes a teacher teaches comes from class IDs: the teacher's IDs on the Staff tab
 * (StaffID, Identifier, Username) are matched, ignoring case, to teacher rows in the Enrollments
 * tab, which give their ClassIDs; the Roster tab supplies the students in each ClassID. The Roster
 * tab's TeacherEmail(s) column is also honored when it is filled in, but in December 2026 it was
 * blank on every row, so it cannot be relied on.
 */

var ROSTER_COLUMNS = {
  studentId: 'StudentID', first: 'First', last: 'Last', classCode: 'ClassCode', title: 'ClassTitle',
  period: 'Period', room: 'Room', school: 'School', teacherEmails: 'TeacherEmail(s)', classId: 'ClassID',
};
var STAFF_COLUMNS = { staffId: 'StaffID', identifier: 'Identifier', username: 'Username', email: 'Email', first: 'First', last: 'Last', role: 'Role' };
var ENROLLMENT_COLUMNS = { classId: 'ClassID', userId: 'UserID', role: 'Role' };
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

/** The Staff tab, this teacher's row, and every ID (lower-cased) they can appear under in Enrollments. */
function staffRecord_(email) {
  var s = rosterTab_('Staff', STAFF_COLUMNS);
  var ids = {};
  var row = null;
  s.rows.forEach(function (r) {
    if (str_(r[s.idx.email]).toLowerCase() !== email) return;
    row = row || r;
    ['staffId', 'identifier', 'username'].forEach(function (k) {
      var v = str_(r[s.idx[k]]).toLowerCase();
      if (v) ids[v] = true;
    });
  });
  return { tab: s, row: row, ids: ids };
}

function isTeacherRole_(role) {
  return /teacher/i.test(str_(role));
}

/** ClassIDs this teacher teaches according to the Enrollments tab, as a {classId: true} map. */
function enrolledClassIds_(email) {
  var staff = staffRecord_(email);
  var out = {};
  if (!Object.keys(staff.ids).length) return out;
  var e = rosterTab_('Enrollments', ENROLLMENT_COLUMNS);
  e.rows.forEach(function (r) {
    if (isTeacherRole_(r[e.idx.role]) && staff.ids[str_(r[e.idx.userId]).toLowerCase()]) out[str_(r[e.idx.classId])] = true;
  });
  return out;
}

/** A test for Roster rows: is this row's student in one of this teacher's classes? */
function teacherRowTest_(email, t) {
  var classIds = enrolledClassIds_(email);
  return function (r) {
    if (classIds[str_(r[t.idx.classId])]) return true;
    return str_(r[t.idx.teacherEmails]).toLowerCase().split(/[;,]/).map(str_).indexOf(email) >= 0;
  };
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
  var teaches = teacherRowTest_(email, t);
  var byClass = {};
  t.rows.forEach(function (r) {
    if (!teaches(r)) return;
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

/** Students in one of this teacher's sections, sorted by last then first name. */
function sectionStudents_(email, sectionKey) {
  var t = rosterTab_('Roster', ROSTER_COLUMNS);
  var teaches = teacherRowTest_(email, t);
  var section = null;
  var students = [];
  t.rows.forEach(function (r) {
    if (str_(r[t.idx.classId]) !== sectionKey || !teaches(r)) return;
    section = section || { sectionKey: sectionKey, title: str_(r[t.idx.title]), period: str_(r[t.idx.period]) };
    students.push({ studentKey: str_(r[t.idx.studentId]), first: str_(r[t.idx.first]), last: str_(r[t.idx.last]) });
  });
  if (!section) throw apiError_('NOT_FOUND', 'That section is not on your roster.');
  students.sort(function (a, b) { return a.last.localeCompare(b.last) || a.first.localeCompare(b.first); });
  return { section: section, students: students };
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
 * Why a teacher does or doesn't see roster sections, and why Roster Sync's own teacher columns may
 * be blank. For the technology office: run it from the Apps Script editor (checkTeacherRoster in
 * local-setup.gs). Reports counts, IDs, section titles and teacher emails, never student names.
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

  // Staff tab
  var staff = staffRecord_(email);
  var s = staff.tab;
  var similar = [];
  var staffIdExact = {};
  var staffIdLower = {};
  s.rows.forEach(function (r) {
    var id = str_(r[s.idx.staffId]);
    if (id) { staffIdExact[id] = true; staffIdLower[id.toLowerCase()] = true; }
    var e = str_(r[s.idx.email]).toLowerCase();
    if (e !== email && localPart && (e.indexOf(localPart) >= 0 || str_(r[s.idx.username]).toLowerCase() === localPart)) similar.push(e || '(blank email)');
  });
  out.staff = {
    onStaffTab: !!staff.row,
    name: staff.row ? str_(staff.row[s.idx.first]) + ' ' + str_(staff.row[s.idx.last]) : '',
    role: staff.row ? str_(staff.row[s.idx.role]) : '',
    ids: Object.keys(staff.ids),
    similarEmails: similar.slice(0, 5),
  };

  // Enrollments tab: this teacher's classes, and whether teacher rows point at Staff IDs at all
  var en = rosterTab_('Enrollments', ENROLLMENT_COLUMNS);
  var roles = {};
  var teacherRows = 0;
  var exact = 0;
  var caseOnly = 0;
  var mine = {};
  en.rows.forEach(function (r) {
    var role = str_(r[en.idx.role]) || '(blank)';
    roles[role] = (roles[role] || 0) + 1;
    if (!isTeacherRole_(role)) return;
    teacherRows++;
    var uid = str_(r[en.idx.userId]);
    if (staffIdExact[uid]) exact++;
    else if (staffIdLower[uid.toLowerCase()]) caseOnly++;
    if (staff.ids[uid.toLowerCase()]) mine[str_(r[en.idx.classId])] = true;
  });
  out.enrollments = {
    rows: en.rows.length,
    roles: roles,
    teacherRows: teacherRows,
    teacherRowsMatchingStaffIdExactly: exact,
    teacherRowsMatchingStaffIdOnlyIgnoringCase: caseOnly,
    classIdsForThisTeacher: Object.keys(mine),
  };

  // Roster tab: students in those classes
  var cols = {};
  Object.keys(ROSTER_COLUMNS).forEach(function (k) { cols[k] = ROSTER_COLUMNS[k]; });
  cols.teacherNames = 'Teacher(s)';
  var t = rosterTab_('Roster', cols);
  var nameKey = staff.row ? (str_(staff.row[s.idx.last]) + ', ' + str_(staff.row[s.idx.first])).toLowerCase() : '';
  var sections = {};
  var seenClass = {};
  var byName = {};
  var blankEmailRows = 0;
  t.rows.forEach(function (r) {
    var emails = str_(r[t.idx.teacherEmails]);
    if (!emails.replace(/[;,\s]/g, '')) blankEmailRows++;
    var classId = str_(r[t.idx.classId]);
    var title = str_(r[t.idx.title]) + (str_(r[t.idx.period]) ? ' (period ' + str_(r[t.idx.period]) + ')' : '');
    if (mine[classId] || emails.toLowerCase().split(/[;,]/).map(str_).indexOf(email) >= 0) {
      sections[title] = (sections[title] || 0) + 1;
      seenClass[classId] = true;
    } else if (nameKey && str_(r[t.idx.teacherNames]).toLowerCase().indexOf(nameKey) >= 0) {
      var k = emails || '(blank)';
      byName[k] = byName[k] || {};
      byName[k][title] = true;
    }
  });
  out.roster = {
    studentRows: t.rows.length,
    rowsWithBlankTeacherEmail: blankEmailRows,
    sectionsForThisTeacher: Object.keys(sections).map(function (k) { return k + ': ' + sections[k] + ' students'; }),
    enrolledClassIdsWithNoStudents: Object.keys(mine).filter(function (id) { return !seenClass[id]; }),
    sectionsListingThisNameWithOtherEmail: Object.keys(byName).map(function (k) { return k + ' -> ' + Object.keys(byName[k]).join(', '); }),
  };

  var sync = out.lastSync ? ' The roster last synced ' + (out.lastSync.finished || out.lastSync.started) + ' (' + out.lastSync.result + ').' : '';
  if (!out.staff.onStaffTab && !out.admin && !out.allowList) {
    out.verdict = 'Not on the Staff tab, the allow-list or the admin list, so sign-in is refused.' + (similar.length ? ' Similar staff emails: ' + similar.slice(0, 5).join(', ') + '.' : '');
  } else if (out.roster.sectionsForThisTeacher.length) {
    out.verdict = 'Hands Up finds ' + out.roster.sectionsForThisTeacher.length + ' section(s) for this teacher: ' + out.roster.sectionsForThisTeacher.join('; ') + '.';
  } else if (out.enrollments.classIdsForThisTeacher.length) {
    out.verdict = 'Enrollments lists ' + out.enrollments.classIdsForThisTeacher.length + ' class(es) for this teacher, but the Roster tab has no students in them yet.' + sync;
  } else if (out.roster.sectionsListingThisNameWithOtherEmail.length) {
    out.verdict = 'Sections list this teacher by name but under a different (or blank) email. Fix the email in eSchoolData; the next nightly sync picks it up.';
  } else if (out.staff.onStaffTab) {
    out.verdict = 'On the Staff tab, but no teacher rows in Enrollments point at their StaffID, Identifier or Username, so they have no classes in eSchoolData yet, or were assigned after the last sync.' + sync;
  } else {
    out.verdict = 'Not in eSchoolData (signed in through the ' + (out.admin ? 'admin list' : 'allow-list') + '), so there are no roster sections. Use "Paste a class list" instead.';
  }

  if (t.rows.length && blankEmailRows === t.rows.length) {
    out.rosterSyncNote = 'TeacherEmail(s) is blank on every Roster row, so Roster Sync is not joining teachers to classes. ' + (
      !teacherRows ? 'The Enrollments tab has no teacher rows at all.'
        : !exact && caseOnly ? 'Teacher enrollments name staff IDs in different letter case from the Staff tab, and Roster Sync looks IDs up exactly. Lower-casing both sides in its indexBy_/refId_ would fix it.'
        : !exact ? 'Teacher enrollments do not name any StaffID on the Staff tab (they may use another ID).'
        : 'Teacher enrollments do match Staff IDs, so the cause is elsewhere in Roster Sync.'
    ) + ' Hands Up does not depend on that column.';
  }
  return out;
}
