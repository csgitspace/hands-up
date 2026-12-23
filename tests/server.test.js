// The Apps Script backend, run in Node through tools/gas/harness.mjs against in-memory Sheets/cache.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { bootGas, signIn, TEACHER, OTHER_TEACHER, ADMIN, STUDENT } from '../tools/gas/fixtures.mjs';

const ok = (r) => { assert.equal(r.ok, true, `${r.code}: ${r.message}`); return r; };
const fails = (r, code) => { assert.equal(r.ok, false); assert.equal(r.code, code, r.message); return r; };

describe('api basics', () => {
  test('rejects a stale client, unknown actions and oversized requests with JSON errors', () => {
    const gas = bootGas();
    fails(gas.call('ping', { apiVersion: 1 }), 'VERSION_MISMATCH');
    fails(gas.call('nope'), 'UNKNOWN_ACTION');
    fails(gas.call('toString'), 'UNKNOWN_ACTION');
    fails(gas.call('ping', { payload: 'x'.repeat(300000) }), 'TOO_LARGE');
    ok(gas.call('ping'));
  });

  test('teacher routes need a teacher token', () => {
    const gas = bootGas();
    fails(gas.call('listClasses'), 'AUTH_EXPIRED');
    fails(gas.call('listClasses', { teacherToken: 'made-up' }), 'AUTH_EXPIRED');
  });

  test('unexpected errors are logged to the Errors tab', () => {
    const gas = bootGas();
    const t = signIn(gas);
    gas.props.ROSTER_SHEET_ID = 'missing';
    gas.cache.clear();
    const r = gas.call('rosterSections', { teacherToken: signIn(gas, ADMIN) });
    fails(r, 'SERVER_ERROR');
    const data = gas.spreadsheets.get(gas.props.DATA_SHEET_ID);
    assert.equal(data.getSheetByName('Errors').getLastRow(), 2);
    assert.ok(t);
  });
});

describe('sign-in', () => {
  test('staff on the Staff tab sign in as teachers; the email is matched case-insensitively', () => {
    const gas = bootGas();
    const r = ok(gas.call('signIn', { idToken: `test:${OTHER_TEACHER}` }));
    assert.equal(r.role, 'teacher');
    assert.equal(ok(gas.call('me', { teacherToken: r.teacherToken })).email, OTHER_TEACHER);
  });

  test('admins sign in even when they are not on the Staff tab', () => {
    const gas = bootGas();
    assert.equal(ok(gas.call('signIn', { idToken: `test:${ADMIN}` })).role, 'admin');
  });

  test('a student account in the same domain is refused', () => {
    fails(bootGas().call('signIn', { idToken: `test:${STUDENT}` }), 'NOT_STAFF');
  });

  test('allow-listed staff can sign in', () => {
    const gas = bootGas();
    gas.props.TEACHER_ALLOWLIST = `aide@example.org, ${STUDENT.toUpperCase()}`;
    ok(gas.call('signIn', { idToken: 'test:aide@example.org' }));
  });

  test('tokens for another domain, another app, or past expiry are refused', () => {
    const gas = bootGas();
    fails(gas.call('signIn', { idToken: 'test:someone@gmail.com' }), 'WRONG_DOMAIN');
    fails(gas.call('signIn', { idToken: `test:${TEACHER}:other-app` }), 'AUTH_INVALID');
    fails(gas.call('signIn', { idToken: `expired:${TEACHER}` }), 'AUTH_EXPIRED');
    fails(gas.call('signIn', { idToken: 'garbage' }), 'AUTH_INVALID');
    fails(gas.call('signIn', {}), 'AUTH_REQUIRED');
  });

  test('sign-in records the teacher; sign-out ends the token', () => {
    const gas = bootGas();
    const t = signIn(gas);
    signIn(gas);
    const teachers = gas.spreadsheets.get(gas.props.DATA_SHEET_ID).getSheetByName('Teachers');
    assert.equal(teachers.getLastRow(), 2, 'one row per teacher');
    ok(gas.call('signOut', { teacherToken: t }));
    fails(gas.call('me', { teacherToken: t }), 'AUTH_EXPIRED');
  });
});

describe('classes', () => {
  test('a teacher sees only their own roster sections', () => {
    const gas = bootGas();
    const r = ok(gas.call('rosterSections', { teacherToken: signIn(gas) }));
    assert.deepEqual(r.sections.map((s) => s.sectionKey), ['SEC-BIO-3', 'SEC-CHEM-5']);
    assert.equal(r.sections[0].students, 28);
  });

  test('a class from the roster numbers students 1..N alphabetically and tells name-alikes apart', () => {
    const gas = bootGas();
    const t = signIn(gas);
    const { classId } = ok(gas.call('createClassFromRoster', { teacherToken: t, sectionKey: 'SEC-BIO-3' }));
    const { students, class: cls } = ok(gas.call('getClass', { teacherToken: t, classId }));
    assert.equal(cls.name, 'Biology');
    assert.deepEqual(students.map((s) => s.cardNumber), Array.from({ length: 28 }, (_, i) => i + 1));
    const emmas = students.filter((s) => s.displayName === 'Emma').map((s) => s.lastInitial).sort();
    assert.ok(emmas.includes('Sh') && emmas.includes('St'), emmas.join());
    assert.equal(ok(gas.call('createClassFromRoster', { teacherToken: t, sectionKey: 'SEC-BIO-3' })).existed, true, 'adding twice returns the existing class');
  });

  test("a teacher cannot import or read another teacher's class", () => {
    const gas = bootGas();
    const t = signIn(gas);
    fails(gas.call('createClassFromRoster', { teacherToken: t, sectionKey: 'SEC-ENG-2' }), 'NOT_FOUND');
    const { classId } = ok(gas.call('createClassFromRoster', { teacherToken: t, sectionKey: 'SEC-BIO-3' }));
    fails(gas.call('getClass', { teacherToken: signIn(gas, OTHER_TEACHER), classId }), 'NOT_FOUND');
  });

  test('a pasted class keeps its order; card numbers must be unique and 1-40', () => {
    const gas = bootGas();
    const t = signIn(gas);
    const { classId } = ok(gas.call('createClass', { teacherToken: t, name: 'Study Hall', students: [{ first: 'Zed', last: 'Zane' }, { first: 'Al', last: 'Able' }] }));
    const { students } = ok(gas.call('getClass', { teacherToken: t, classId }));
    assert.deepEqual(students.map((s) => `${s.cardNumber} ${s.displayName}`), ['1 Zed', '2 Al']);
    const swapped = students.map((s) => ({ ...s, cardNumber: 3 - s.cardNumber }));
    assert.deepEqual(ok(gas.call('updateClass', { teacherToken: t, classId, students: swapped })).students.map((s) => `${s.cardNumber} ${s.displayName}`), ['1 Al', '2 Zed']);
    fails(gas.call('updateClass', { teacherToken: t, classId, students: students.map((s) => ({ ...s, cardNumber: 5 })) }), 'BAD_REQUEST');
    fails(gas.call('updateClass', { teacherToken: t, classId, students: [{ ...students[0], cardNumber: 41 }] }), 'BAD_REQUEST');
  });

  test('a roster refresh adds newcomers at the lowest free numbers, deactivates leavers, and renumbers no one', () => {
    const gas = bootGas();
    const t = signIn(gas);
    const { classId } = ok(gas.call('createClassFromRoster', { teacherToken: t, sectionKey: 'SEC-CHEM-5' }));
    const before = ok(gas.call('getClass', { teacherToken: t, classId })).students;
    const roster = gas.spreadsheets.get(gas.props.ROSTER_SHEET_ID).getSheetByName('Roster');
    const leaver = before.find((s) => s.cardNumber === 3);
    roster.data = roster.data.filter((r) => !(r[0] === leaver.studentKey && r[12] === 'SEC-CHEM-5'));
    roster.data.push(['777001', 'New', 'Kid', '', '9', 'RHHS', 'CHEM201-5', 'Chemistry', '5', '216', 'Teacher, Test', TEACHER, 'SEC-CHEM-5']);
    const after = ok(gas.call('refreshClassFromRoster', { teacherToken: t, classId }));
    assert.equal(after.added, 1);
    assert.equal(after.removed, 1);
    const newKid = after.students.find((s) => s.studentKey === '777001');
    assert.equal(newKid.cardNumber, 3, 'takes the freed card');
    for (const s of before.filter((x) => x.studentKey !== leaver.studentKey)) {
      assert.equal(after.students.find((x) => x.studentKey === s.studentKey).cardNumber, s.cardNumber);
    }
    assert.equal(after.students.find((s) => s.studentKey === leaver.studentKey).active, false);
  });
});

describe('roster check (why a teacher has no sections)', () => {
  const addStaff = (gas, email, first, last) => {
    gas.spreadsheets.get(gas.props.ROSTER_SHEET_ID).getSheetByName('Staff').data.push(['T9', 't9', email.split('@')[0], email, first, last, 'teacher', 'S1']);
    gas.cache.clear();
  };
  const roster = (gas) => gas.spreadsheets.get(gas.props.ROSTER_SHEET_ID).getSheetByName('Roster');

  test('sections are found by class ID through Enrollments, even with blank teacher emails on the Roster tab', () => {
    const gas = bootGas();
    const r = gas.ctx.rosterCheck_(TEACHER.toUpperCase());
    assert.equal(r.staff.onStaffTab, true);
    assert.deepEqual([...r.enrollments.classIdsForThisTeacher].sort(), ['SEC-BIO-3', 'SEC-CHEM-5']);
    assert.deepEqual([...r.roster.sectionsForThisTeacher], ['Biology (period 3): 28 students', 'Chemistry (period 5): 24 students']);
    assert.match(r.verdict, /finds 2 section/);
    assert.equal(r.lastSync.result, 'OK');
    assert.match(r.rosterSyncNote, /blank on every Roster row.*different letter case/);
  });

  test('with teacher emails on the Roster tab and no teacher enrollments, the email still works', () => {
    const gas = bootGas({ teacherEmails: true });
    const en = gas.spreadsheets.get(gas.props.ROSTER_SHEET_ID).getSheetByName('Enrollments');
    en.data = en.data.filter((row) => row[3] !== 'teacher');
    assert.deepEqual(ok(gas.call('rosterSections', { teacherToken: signIn(gas) })).sections.map((s) => s.sectionKey), ['SEC-BIO-3', 'SEC-CHEM-5']);
    assert.equal(gas.ctx.rosterCheck_(TEACHER).rosterSyncNote, undefined);
  });

  test('on the Staff tab but no teacher enrollments: no classes yet, or assigned after the last sync', () => {
    const gas = bootGas();
    addStaff(gas, 'csmith@example.org', 'Casey', 'Smith');
    const r = gas.ctx.rosterCheck_('csmith@example.org');
    assert.equal(r.roster.sectionsForThisTeacher.length, 0);
    assert.match(r.verdict, /no teacher rows in Enrollments point at.*last synced/);
  });

  test('a class in Enrollments with no students yet', () => {
    const gas = bootGas();
    addStaff(gas, 'csmith@example.org', 'Casey', 'Smith');
    gas.spreadsheets.get(gas.props.ROSTER_SHEET_ID).getSheetByName('Enrollments').data.push(['E900', 'SEC-NEW-1', 't9', 'teacher', 'true', 'S1', '', '']);
    const r = gas.ctx.rosterCheck_('csmith@example.org');
    assert.deepEqual([...r.roster.enrolledClassIdsWithNoStudents], ['SEC-NEW-1']);
    assert.match(r.verdict, /Enrollments lists 1 class\(es\).*no students/);
  });

  test('sections that carry the teacher by name but under another email', () => {
    const gas = bootGas();
    addStaff(gas, 'csmith@example.org', 'Casey', 'Smith');
    roster(gas).data.push(['777002', 'Kid', 'One', '', '9', 'RHHS', 'ALG-1', 'Algebra', '1', '101', 'Smith, Casey', 'casey.smith@example.org', 'SEC-ALG-1']);
    const r = gas.ctx.rosterCheck_('csmith@example.org');
    assert.deepEqual([...r.roster.sectionsListingThisNameWithOtherEmail], ['casey.smith@example.org -> Algebra (period 1)']);
    assert.match(r.verdict, /different \(or blank\) email/);
  });

  test('not staff at all, and an admin who is not in eSchoolData', () => {
    const gas = bootGas();
    assert.match(gas.ctx.rosterCheck_('nobody@example.org').verdict, /sign-in is refused/);
    assert.match(gas.ctx.rosterCheck_(ADMIN).verdict, /Not in eSchoolData \(signed in through the admin list\)/);
  });

  test('an empty section list is not cached, so a roster fix shows up at once', () => {
    const gas = bootGas();
    addStaff(gas, 'csmith@example.org', 'Casey', 'Smith');
    const t = signIn(gas, 'csmith@example.org');
    const first = ok(gas.call('rosterSections', { teacherToken: t }));
    assert.equal(first.sections.length, 0);
    assert.equal(first.lastSync.finished, '2026-12-22T07:04:00.000Z');
    roster(gas).data.push(['777003', 'Kid', 'Two', '', '9', 'RHHS', 'ALG-2', 'Algebra', '2', '101', 'Smith, Casey', 'csmith@example.org', 'SEC-ALG-2']);
    assert.equal(ok(gas.call('rosterSections', { teacherToken: t })).sections.length, 1);
  });
});

describe('question sets', () => {
  const q = (text, correct = 'A') => ({ text, A: 'one', B: 'two', C: 'three', correct });

  test('save, list, edit (question IDs kept), duplicate, delete', () => {
    const gas = bootGas();
    const t = signIn(gas);
    const saved = ok(gas.call('saveSet', { teacherToken: t, set: { title: 'Unit 1' }, questions: [q('first'), q('second', 'C')] }));
    const ids = saved.questions.map((x) => x.questionId);
    const edited = ok(gas.call('saveSet', { teacherToken: t, set: { setId: saved.set.setId, title: 'Unit 1b' }, questions: [saved.questions[1], q('new'), saved.questions[0]] }));
    assert.deepEqual(edited.questions.map((x) => x.text), ['second', 'new', 'first']);
    assert.equal(edited.questions[0].questionId, ids[1]);
    assert.equal(edited.questions[2].questionId, ids[0]);
    const copy = ok(gas.call('duplicateSet', { teacherToken: t, setId: saved.set.setId }));
    assert.equal(copy.set.title, 'Unit 1b (copy)');
    assert.ok(copy.questions.every((x) => !ids.includes(x.questionId)), 'a copy gets new question IDs');
    assert.equal(ok(gas.call('listSets', { teacherToken: t })).sets.length, 2);
    ok(gas.call('deleteSet', { teacherToken: t, setId: saved.set.setId }));
    const left = ok(gas.call('listSets', { teacherToken: t })).sets;
    assert.deepEqual(left.map((s) => s.title), ['Unit 1b (copy)']);
    assert.equal(left[0].questions, 3);
  });

  test('district sharing: others can read and duplicate but not change', () => {
    const gas = bootGas();
    const t = signIn(gas);
    const other = signIn(gas, OTHER_TEACHER);
    const priv = ok(gas.call('saveSet', { teacherToken: t, set: { title: 'Mine' }, questions: [q('a')] }));
    fails(gas.call('getSet', { teacherToken: other, setId: priv.set.setId }), 'NOT_FOUND');
    const shared = ok(gas.call('saveSet', { teacherToken: t, set: { setId: priv.set.setId, title: 'Mine', shared: 'district' }, questions: priv.questions }));
    const seen = ok(gas.call('getSet', { teacherToken: other, setId: shared.set.setId }));
    assert.equal(seen.set.mine, false);
    fails(gas.call('saveSet', { teacherToken: other, set: { setId: shared.set.setId, title: 'Hijack' }, questions: [] }), 'FORBIDDEN');
    fails(gas.call('deleteSet', { teacherToken: other, setId: shared.set.setId }), 'NOT_FOUND');
    assert.equal(ok(gas.call('duplicateSet', { teacherToken: other, setId: shared.set.setId })).set.mine, true);
  });

  test('validation', () => {
    const gas = bootGas();
    const t = signIn(gas);
    fails(gas.call('saveSet', { teacherToken: t, set: { title: '' }, questions: [] }), 'BAD_REQUEST');
    fails(gas.call('saveSet', { teacherToken: t, set: { title: 'x' }, questions: [{ text: 'no choices' }] }), 'BAD_REQUEST');
    fails(gas.call('saveSet', { teacherToken: t, set: { title: 'x' }, questions: [{ text: 't', A: 'a', B: 'b', correct: 'C' }] }), 'BAD_REQUEST');
    fails(gas.call('saveSet', { teacherToken: t, set: { title: 'x' }, questions: [{ text: 't', A: 'a', B: 'b', D: 'd' }] }), 'BAD_REQUEST');
    ok(gas.call('saveSet', { teacherToken: t, set: { title: 'poll' }, questions: [{ text: 'Opinion?', A: 'yes', B: 'no' }] }));
  });
});

describe('live sessions', () => {
  function liveSession() {
    const gas = bootGas();
    const t = signIn(gas);
    const { classId } = ok(gas.call('createClassFromRoster', { teacherToken: t, sectionKey: 'SEC-BIO-3' }));
    const set = ok(gas.call('saveSet', {
      teacherToken: t, set: { title: 'Cells' },
      questions: [{ text: 'Q1', A: 'a', B: 'b', C: 'c', D: 'd', correct: 'B' }, { text: 'Q2', A: 'true', B: 'false', correct: 'A' }],
    }));
    const s = ok(gas.call('startSession', { teacherToken: t, classId, setId: set.set.setId }));
    const scan = ok(gas.call('join', { code: s.joinCode.toLowerCase(), role: 'scan' }));
    const present = ok(gas.call('join', { code: s.joinCode, role: 'present' }));
    const as = (who) => (who === 'control' ? { teacherToken: t } : { deviceToken: who === 'scan' ? scan.deviceToken : present.deviceToken });
    const cmd = (who, c, args) => gas.call('command', { ...as(who), sessionId: s.sessionId, cmd: c, args });
    const view = (who) => ok(gas.call('poll', { ...as(who), sessionId: s.sessionId, since: -1 })).view;
    const observe = (obs, qKey = view('scan').qKey, sentAt = Date.now()) =>
      gas.call('observe', { deviceToken: scan.deviceToken, sessionId: s.sessionId, deviceId: 'ipad-1', deviceLabel: 'iPad', qKey, sentAt, obs });
    return { gas, t, s, scan, present, cmd, view, observe };
  }

  test('privacy: scanners and the panel never see names; the correct answer only reaches the panel at reveal', () => {
    const L = liveSession();
    assert.equal(L.view('present').joinCode, L.s.joinCode, 'panel shows the join code in the lobby');
    ok(L.cmd('control', 'next'));
    const now = Date.now();
    ok(L.observe([{ card: 1, answer: 'B', t: now }, { card: 2, answer: 'C', t: now }]));
    for (const role of ['scan', 'present']) {
      const json = JSON.stringify(L.view(role));
      assert.ok(!/Emma|Wren|roster|studentKey|"correct"|900\d{3}/.test(json), `${role} view leaks: ${json}`);
    }
    assert.equal(L.view('present').counts, undefined, 'no distribution before reveal');
    assert.equal(L.view('present').joinCode, undefined, 'join code only in the lobby');
    ok(L.cmd('control', 'next'));
    ok(L.cmd('control', 'next'));
    const p = L.view('present');
    assert.equal(p.status, 'revealed');
    assert.equal(p.correct, 'B');
    assert.deepEqual(p.counts, { A: 0, B: 1, C: 1, D: 0 });
    assert.ok(!JSON.stringify(L.view('scan')).includes('"correct"'), 'scanners never get the correct answer');
    const c = L.view('control');
    assert.equal(c.question.correct, 'B');
    assert.deepEqual(c.answers, { 1: 'B', 2: 'C' });
    assert.ok(c.roster[0].name);
  });

  test('roles: the panel cannot command; the iPad remote can step but not end or jump', () => {
    const L = liveSession();
    fails(L.cmd('present', 'next'), 'FORBIDDEN');
    assert.equal(ok(L.cmd('scan', 'next')).view.status, 'question_open');
    fails(L.cmd('scan', 'end'), 'FORBIDDEN');
    fails(L.cmd('scan', 'open', { index: 1 }), 'FORBIDDEN');
    fails(L.cmd('scan', 'quick'), 'FORBIDDEN');
    assert.equal(ok(L.cmd('scan', 'next')).view.status, 'question_closed');
    assert.equal(ok(L.cmd('scan', 'reveal')).view.status, 'revealed');
    fails(L.gas.call('poll', { teacherToken: signIn(L.gas, OTHER_TEACHER), sessionId: L.s.sessionId, since: -1 }), 'FORBIDDEN');
    fails(L.gas.call('poll', { deviceToken: 'nope', sessionId: L.s.sessionId, since: -1 }), 'FORBIDDEN');
  });

  test('observations: only roster cards, only A-D, only for the open question', () => {
    const L = liveSession();
    const lobbyKey = L.view('scan').qKey;
    assert.equal(ok(L.observe([{ card: 1, answer: 'A', t: Date.now() }], lobbyKey)).accepted, 0, 'nothing counts in the lobby');
    ok(L.cmd('control', 'next'));
    const q1 = L.view('scan').qKey;
    const now = Date.now();
    assert.equal(ok(L.observe([{ card: 1, answer: 'A', t: now }, { card: 39, answer: 'A', t: now }, { card: 2, answer: 'E', t: now }])).accepted, 1);
    ok(L.cmd('control', 'next'));
    ok(L.cmd('control', 'next'));
    ok(L.cmd('control', 'next')); // open Q2
    assert.equal(ok(L.observe([{ card: 3, answer: 'B', t: Date.now() }], q1)).accepted, 0, 'a late batch for Q1 never counts toward Q2');
    assert.equal(L.view('control').answered, 0);
  });

  test('polls are tiny when nothing changed', () => {
    const L = liveSession();
    const v = L.view('present').v;
    assert.deepEqual(Object.keys(ok(L.gas.call('poll', { deviceToken: L.present.deviceToken, sessionId: L.s.sessionId, since: v }))).sort(), ['apiVersion', 'ok', 'requestId', 'serverMs', 'unchanged', 'v']);
  });

  test('responses reach Sheets and the session summary is written at the end', () => {
    const L = liveSession();
    ok(L.cmd('control', 'next'));
    const now = Date.now();
    ok(L.observe([{ card: 1, answer: 'B', t: now }, { card: 2, answer: 'A', t: now }, { card: 3, answer: 'B', t: now }]));
    ok(L.cmd('control', 'next'));
    ok(L.cmd('control', 'next'));
    ok(L.cmd('control', 'next')); // Q2: leaving Q1 writes it
    ok(L.observe([{ card: 1, answer: 'A', t: Date.now() }]));
    const end = ok(L.cmd('control', 'end'));
    assert.equal(end.view.status, 'ended');
    assert.equal(end.warning, undefined);
    const responses = [...L.gas.spreadsheets.values()].find((x) => x.getName().startsWith('Hands Up Responses')).getSheetByName('Responses');
    assert.equal(responses.getLastRow() - 1, 4, '3 answers to Q1 + 1 to Q2');
    assert.deepEqual(responses.data.slice(1, 4).map((r) => [r[2], r[4], r[5]]), [['1', 'B', 'true'], ['2', 'A', 'false'], ['3', 'B', 'true']]);
    const row = L.gas.spreadsheets.get(L.gas.props.DATA_SHEET_ID).getSheetByName('Sessions').data[1];
    assert.equal(row[6], 'ended');
    const summary = JSON.parse(row[8]);
    assert.deepEqual(summary.questions.map((q) => [q.answered, q.right]), [[3, 2], [1, 1]]);
    fails(L.gas.call('join', { code: L.s.joinCode, role: 'scan' }), 'BAD_CODE');
    fails(L.cmd('control', 'next'), 'SESSION_ENDED');
    assert.equal(ok(L.gas.call('listSessions', { teacherToken: L.t })).sessions[0].status, 'ended');
  });

  test('a wrong join code is refused', () => {
    const L = liveSession();
    fails(L.gas.call('join', { code: 'ZZZZ' === L.s.joinCode ? 'BBBB' : 'ZZZZ' }), 'BAD_CODE');
    fails(L.gas.call('join', { code: '' }), 'BAD_CODE');
  });
});

describe('state machine (pure)', () => {
  const gas = bootGas();
  const fresh = () => gas.ctx.newSessionState_({
    sessionId: 'S1', teacherEmail: TEACHER, classId: 'C1', className: 'Bio', joinCode: 'BCDF', scanToken: 's', presentToken: 'p', now: 0,
    questions: [{ id: 'q1', text: 'one', A: 'a', B: 'b', correct: 'A' }, { id: 'q2', text: 'two', A: 'a', B: 'b', correct: 'B' }],
    roster: [{ c: 1, k: 'k1', n: 'Ann A.' }, { c: 2, k: 'k2', n: 'Bo B.' }],
  });
  const run = (s, cmd, now, args) => gas.ctx.sessionCommand_(s, 'control', cmd, args, now);
  const see = (s, obs, now) => gas.ctx.sessionObserve_(s, 'd1', 'iPad', gas.ctx.questionKey_(s), obs, 0, now);

  test('next walks open -> closed -> revealed -> next question, then stops at the last', () => {
    const s = fresh();
    const seen = [];
    for (let i = 0; i < 7; i++) {
      const out = run(s, 'next', 1000 * (i + 1));
      seen.push(`${s.status}:${s.qIndex}${out.note ? `:${out.note}` : ''}`);
    }
    assert.deepEqual(seen, ['question_open:0', 'question_closed:0', 'revealed:0', 'question_open:1', 'question_closed:1', 'revealed:1', 'revealed:1:last']);
  });

  test('observations are accepted until 1.5 s after close (by observation time)', () => {
    const s = fresh();
    run(s, 'next', 10000);
    run(s, 'close', 20000);
    assert.equal(see(s, [{ card: 1, answer: 'A', t: 21400 }], 22000).accepted, 1);
    assert.equal(see(s, [{ card: 2, answer: 'B', t: 21600 }], 22000).accepted, 0);
    assert.equal(see(s, [{ card: 2, answer: 'B', t: 8500 }], 22000).accepted, 0, 'before the question opened (beyond 1 s of clock skew)');
  });

  test('a letter the question does not offer is ignored; quick questions take any letter', () => {
    const s = fresh(); // q1 offers only A and B
    run(s, 'next', 1000);
    assert.equal(see(s, [{ card: 1, answer: 'C', t: 1500 }, { card: 2, answer: 'B', t: 1500 }], 1500).accepted, 1);
    run(s, 'quick', 2000);
    assert.equal(see(s, [{ card: 1, answer: 'D', t: 2500 }], 2500).accepted, 1);
  });

  test('the newest reading wins across scanners; first-seen time is kept', () => {
    const s = fresh();
    run(s, 'next', 1000);
    see(s, [{ card: 1, answer: 'A', t: 2000 }], 2000);
    see(s, [{ card: 1, answer: 'B', t: 3000 }], 3000);
    see(s, [{ card: 1, answer: 'C', t: 2500 }], 3100);
    assert.deepEqual(JSON.parse(JSON.stringify(s.answers[1])), { a: 'B', f: 2000, t: 3000 });
  });

  test('responses are recorded once: at reveal after the grace window, else when moving on', () => {
    const s = fresh();
    run(s, 'next', 1000);
    see(s, [{ card: 1, answer: 'A', t: 1500 }], 1500);
    run(s, 'close', 2000);
    assert.equal(run(s, 'reveal', 2500).persist.length, 0, 'too soon after close');
    assert.equal(run(s, 'next', 9000).persist.length, 1, 'written when the next question opens');
    run(s, 'close', 10000);
    assert.equal(run(s, 'reveal', 20000).persist.length, 1);
    assert.equal(run(s, 'end', 30000).persist.length, 0, 'not written twice');
  });

  test('a quick question can take its correct answer at reveal and does not move the set position', () => {
    const s = fresh();
    run(s, 'next', 1000);
    run(s, 'quick', 2000);
    assert.equal(s.qIndex, 0);
    assert.equal(s.current.quick, true);
    run(s, 'close', 3000);
    run(s, 'reveal', 9000, { correct: 'D' });
    assert.equal(s.current.correct, 'D');
    run(s, 'next', 10000);
    assert.equal(s.qIndex, 1, 'next resumes the set');
  });

  test('a session without a set has nothing for next to open', () => {
    const s = fresh();
    s.questions = [];
    assert.equal(run(s, 'next', 1).note, 'no_questions');
  });
});
