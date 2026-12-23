// Fake district data for tests and the local dev server. Every name here is made up.

import { createGas, tokeninfoMock } from './harness.mjs';

export const DOMAIN = 'example.org'; // reserved domain: fake data never names a real mailbox
export const TEACHER = 'teacher@example.org';
export const OTHER_TEACHER = 'other@example.org';
export const ADMIN = 'admin@example.org';
export const STUDENT = 'student@example.org';

const FIRST = ['Ava', 'Ben', 'Cora', 'Dev', 'Emma', 'Finn', 'Gia', 'Hugo', 'Isla', 'Jack', 'Kai', 'Lena', 'Milo', 'Nora', 'Owen', 'Pia', 'Quinn', 'Rosa', 'Sam', 'Tara', 'Uma', 'Vic', 'Wren', 'Xavi', 'Yara', 'Zane'];
const LAST = ['Adler', 'Brooks', 'Castillo', 'Dunn', 'Ellis', 'Fox', 'Grant', 'Hale', 'Ingram', 'Jensen', 'Keller', 'Lowe', 'Marsh', 'Nash', 'Ortiz', 'Pratt', 'Reyes', 'Shaw', 'Tate', 'Vance', 'Wade', 'Young'];

export const SECTIONS = [
  { classId: 'SEC-BIO-3', code: 'BIO101-3', title: 'Biology', period: '3', room: '214', teacher: TEACHER, students: 28, offset: 0 },
  { classId: 'SEC-CHEM-5', code: 'CHEM201-5', title: 'Chemistry', period: '5', room: '216', teacher: TEACHER, students: 24, offset: 7 },
  { classId: 'SEC-ENG-2', code: 'ENG101-2', title: 'English 9', period: '2', room: '108', teacher: OTHER_TEACHER, students: 25, offset: 3 },
];

/** Students for a section. Two "Emma S" students in Biology exercise name disambiguation. */
export function sectionStudents(sec) {
  const out = [];
  for (let i = 0; i < sec.students; i++) {
    const n = i + sec.offset;
    out.push({ id: `${900100 + n}`, first: FIRST[n % FIRST.length], last: LAST[(n * 7) % LAST.length] });
  }
  if (sec.classId === 'SEC-BIO-3') {
    out[0] = { id: '900901', first: 'Emma', last: 'Shaw' };
    out[1] = { id: '900902', first: 'Emma', last: 'Stone' };
  }
  return out;
}

const STAFF_IDS = { [TEACHER]: 'GUID-T1', [OTHER_TEACHER]: 'GUID-T2' };

/**
 * A fake Roster Sync master Sheet shaped like the real one. As on the real sheet (December 2026),
 * the Roster tab's Teacher(s) / TeacherEmail(s) columns are blank and the teacher-to-class link lives
 * only in Enrollments, whose teacher UserIDs differ in letter case from the Staff tab's StaffIDs.
 * Pass {teacherEmails: true} to fill the Roster tab's teacher columns instead.
 */
export function seedRoster(gas, sections = SECTIONS, { teacherEmails = false } = {}) {
  const ss = gas.createSpreadsheet('Roster Sync (fake)');
  ss.getSheets()[0].setName('Roster');
  const roster = ss.getSheetByName('Roster');
  roster.data.push(['StudentID', 'First', 'Last', 'StudentEmail', 'Grade', 'School', 'ClassCode', 'ClassTitle', 'Period', 'Room', 'Teacher(s)', 'TeacherEmail(s)', 'ClassID']);
  const enrollments = ss.insertSheet('Enrollments');
  enrollments.data.push(['EnrollmentID', 'ClassID', 'UserID', 'Role', 'Primary', 'SchoolID', 'BeginDate', 'EndDate']);
  let e = 0;
  for (const sec of sections) {
    enrollments.data.push([`E${++e}`, sec.classId, STAFF_IDS[sec.teacher].toLowerCase(), 'teacher', 'true', 'S1', '', '']);
    for (const st of sectionStudents(sec)) {
      roster.data.push([st.id, st.first, st.last, `${st.first}.${st.last}@${DOMAIN}`.toLowerCase(), '9', 'Roy-Hart High School', sec.code, sec.title, sec.period, sec.room,
        teacherEmails ? 'Teacher, Test' : '', teacherEmails ? sec.teacher : '', sec.classId]);
      enrollments.data.push([`E${++e}`, sec.classId, st.id, 'student', 'false', 'S1', '', '']);
    }
  }
  const staff = ss.insertSheet('Staff');
  staff.data.push(['StaffID', 'Identifier', 'Username', 'Email', 'First', 'Last', 'Role', 'SchoolIDs']);
  staff.data.push([STAFF_IDS[TEACHER], 'E1001', 'teacher', TEACHER, 'Test', 'Teacher', 'teacher', 'S1']);
  staff.data.push([STAFF_IDS[OTHER_TEACHER], 'E1002', 'other', OTHER_TEACHER.toUpperCase(), 'Other', 'Teacher', 'teacher', 'S1']);
  const status = ss.insertSheet('Sync Status');
  status.data.push(['Started', 'Finished', 'Result', 'Details']);
  status.data.push(['2026-12-22T07:00:00.000Z', '2026-12-22T07:04:00.000Z', 'OK', 'Roster: 77 rows']);
  gas.props.ROSTER_SHEET_ID = ss.getId();
  return ss;
}

/** A fully set-up fake backend: properties, roster, data spreadsheet. */
export function bootGas({ withRoster = true, teacherEmails = false } = {}) {
  const gas = createGas({
    properties: { OAUTH_CLIENT_ID: 'test-client.apps.googleusercontent.com', ADMIN_EMAILS: ADMIN, ALLOWED_DOMAIN: DOMAIN },
    fetch: tokeninfoMock(),
  });
  if (withRoster) seedRoster(gas, SECTIONS, { teacherEmails });
  gas.ctx.setup();
  return gas;
}

export function signIn(gas, email = TEACHER) {
  const r = gas.call('signIn', { idToken: `test:${email}` });
  if (!r.ok) throw new Error(`signIn failed: ${r.code} ${r.message}`);
  return r.teacherToken;
}
