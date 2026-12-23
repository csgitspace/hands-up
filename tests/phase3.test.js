// Phase 3 backend: question import (CSV, Google Sheet, Google Form), reports, admin overview.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { bootGas, signIn, TEACHER, OTHER_TEACHER, ADMIN } from '../tools/gas/fixtures.mjs';

const ok = (r) => { assert.equal(r.ok, true, `${r.code}: ${r.message}`); return r; };
const fails = (r, code) => { assert.equal(r.ok, false); assert.equal(r.code, code, r.message); return r; };
const plain = (x) => JSON.parse(JSON.stringify(x));

describe('import: CSV', () => {
  test('letters, numbers or choice text mark the correct answer; a title row above the header is fine', () => {
    const gas = bootGas();
    const csv = [
      'Unit 3 quiz,,,,,',
      'Question,A,B,C,D,Correct',
      'Powerhouse of the cell?,Nucleus,Mitochondria,Ribosome,Golgi,B',
      '"Plants make food by, mostly",photosynthesis,respiration,,,1',
      'Cells are alive,True,False,,,true',
      ',,,,,',
      'Opinion poll,Yes,No,,,',
    ].join('\r\n');
    const r = ok(gas.call('importPreview', { teacherToken: signIn(gas), csv, fileName: 'unit3.csv' }));
    assert.equal(r.source.title, 'unit3.csv');
    assert.deepEqual(r.questions.map((q) => [q.text, q.correct]), [
      ['Powerhouse of the cell?', 'B'], ['Plants make food by, mostly', 'A'], ['Cells are alive', 'A'], ['Opinion poll', ''],
    ]);
    assert.deepEqual(plain(r.warnings), []);
  });

  test('Kahoot / Quizizz column names; too many choices, missing choices and two correct answers are reported', () => {
    const gas = bootGas();
    const csv = [
      'Question - max 120 characters,Answer 1 - max 75 characters,Answer 2,Answer 3,Answer 4,Answer 5,Time limit (sec),Correct answer(s) - choose at least one',
      'Capital of NY?,Albany,NYC,Buffalo,Rochester,,20,1',
      'Five choices,a,b,c,d,e,20,1',
      'Only one choice,a,,,,,20,1',
      'Two right,a,b,c,,,20,"1,3"',
    ].join('\n');
    const r = ok(gas.call('importPreview', { teacherToken: signIn(gas), csv }));
    assert.deepEqual(r.questions.map((q) => [q.text, q.correct]), [['Capital of NY?', 'A'], ['Two right', 'A']]);
    assert.equal(r.warnings.length, 3);
    assert.match(r.warnings.join(' '), /more than four choices.*needs question text.*more than one correct/);
  });

  test('a file without a question table is refused, and nothing from it is returned', () => {
    const gas = bootGas();
    fails(gas.call('importPreview', { teacherToken: signIn(gas), csv: 'StudentID,First,Last\n900100,Ava,Adler' }), 'BAD_IMPORT');
    fails(gas.call('importPreview', { teacherToken: signIn(gas), csv: '' }), 'BAD_IMPORT');
  });
});

describe('import: Google Sheet', () => {
  const quizSheet = (gas, { editors = [TEACHER] } = {}) => {
    const ss = gas.createSpreadsheet('Bio quiz');
    ss.editors = editors;
    ss.getSheets()[0].setName('Intro');
    ss.getSheets()[0].data.push(['Notes only']);
    const tab = ss.insertSheet('Quiz');
    tab.data.push(['Question', 'A', 'B', 'C', 'Answer']);
    tab.data.push(['What carries oxygen?', 'Plasma', 'Red cells', 'Platelets', 'Red cells']);
    return { ss, url: `https://docs.google.com/spreadsheets/d/${ss.getId()}-padding-to-length/edit#gid=${tab.getSheetId()}`, tab };
  };
  const urlFor = (id, gid = '') => `https://docs.google.com/spreadsheets/d/${id}/edit${gid}`;

  test('reads the tab in the link; the correct answer can be the choice text', () => {
    const gas = bootGas();
    const { ss, tab } = quizSheet(gas);
    const r = ok(gas.call('importPreview', { teacherToken: signIn(gas), url: urlFor(ss.getId(), `#gid=${tab.getSheetId()}`) }));
    assert.equal(r.source.title, 'Bio quiz · Quiz');
    assert.deepEqual(r.questions.map((q) => [q.text, q.correct]), [['What carries oxygen?', 'B']]);
  });

  test('a teacher who cannot open the file themselves is refused', () => {
    const gas = bootGas();
    const { ss, tab } = quizSheet(gas, { editors: [OTHER_TEACHER] });
    fails(gas.call('importPreview', { teacherToken: signIn(gas), url: urlFor(ss.getId(), `#gid=${tab.getSheetId()}`) }), 'FORBIDDEN');
  });

  test("the district's own sheets are refused, even for admins", () => {
    const gas = bootGas();
    fails(gas.call('importPreview', { teacherToken: signIn(gas, ADMIN), url: urlFor(gas.props.ROSTER_SHEET_ID) }), 'FORBIDDEN');
    fails(gas.call('importPreview', { teacherToken: signIn(gas, ADMIN), url: urlFor(gas.props.DATA_SHEET_ID) }), 'FORBIDDEN');
  });

  test('a file not shared with the service account says who to share it with', () => {
    const gas = bootGas();
    const r = fails(gas.call('importPreview', { teacherToken: signIn(gas), url: urlFor('1abcdefghijklmnopqrstuvwxyz0123456789') }), 'NO_ACCESS');
    assert.match(r.message, /service-account@example\.org/);
    assert.equal(ok(gas.call('importInfo', { teacherToken: signIn(gas) })).serviceEmail, 'service-account@example.org');
  });
});

describe('import: Google Form', () => {
  const FORM_ID = '1FormIdForTestingPurposes_abcdefghij';
  const addForm = (gas, { editors = [TEACHER], quiz = true } = {}) => {
    gas.forms.set(FORM_ID, {
      title: 'Cells exit ticket', editors,
      items: [
        { type: 'MULTIPLE_CHOICE', title: 'Powerhouse?', choices: [{ value: 'Nucleus' }, { value: 'Mitochondria', correct: quiz }, { value: 'Ribosome' }] },
        { type: 'SECTION_HEADER', title: 'Part 2', choices: [] },
        { type: 'TEXT', title: 'Explain', choices: [] },
        { type: 'LIST', title: 'True or false: cells divide', choices: [{ value: 'True', correct: quiz }, { value: 'False' }] },
        { type: 'MULTIPLE_CHOICE', title: 'Five options', choices: 'abcde'.split('').map((value) => ({ value })) },
      ],
    });
  };
  const edit = `https://docs.google.com/forms/d/${FORM_ID}/edit`;

  test('multiple-choice and dropdown questions with the quiz answer key', () => {
    const gas = bootGas();
    addForm(gas);
    const r = ok(gas.call('importPreview', { teacherToken: signIn(gas), url: edit }));
    assert.equal(r.source.title, 'Cells exit ticket');
    assert.deepEqual(r.questions.map((q) => [q.text, q.A, q.correct]), [['Powerhouse?', 'Nucleus', 'B'], ['True or false: cells divide', 'True', 'A']]);
    assert.match(r.warnings.join(' '), /5 choices.*Skipped 1 question that aren't multiple choice/);
  });

  test('a form that is not a quiz imports without answers and says so', () => {
    const gas = bootGas();
    addForm(gas, { quiz: false });
    const r = ok(gas.call('importPreview', { teacherToken: signIn(gas), url: edit }));
    assert.ok(r.questions.every((q) => !q.correct));
    assert.match(r.warnings.join(' '), /Make this a quiz/);
  });

  test("the students' link is explained; someone else's form is refused", () => {
    const gas = bootGas();
    addForm(gas, { editors: [OTHER_TEACHER] });
    fails(gas.call('importPreview', { teacherToken: signIn(gas), url: 'https://docs.google.com/forms/d/e/1FAIpQLSc_published/viewform' }), 'BAD_IMPORT');
    fails(gas.call('importPreview', { teacherToken: signIn(gas), url: 'https://forms.gle/abc123' }), 'BAD_IMPORT');
    fails(gas.call('importPreview', { teacherToken: signIn(gas), url: edit }), 'FORBIDDEN');
    fails(gas.call('importPreview', { teacherToken: signIn(gas), url: 'https://example.com/quiz' }), 'BAD_IMPORT');
  });
});

/** Run a whole session through the API. answers: one {card: letter} map per question. */
function runSession(gas, t, classId, setId, answers) {
  const s = ok(gas.call('startSession', { teacherToken: t, classId, setId }));
  const scan = ok(gas.call('join', { code: s.joinCode, role: 'scan' }));
  answers.forEach((map, index) => {
    ok(gas.call('command', { teacherToken: t, sessionId: s.sessionId, cmd: 'open', args: { index } }));
    const qKey = ok(gas.call('poll', { deviceToken: scan.deviceToken, sessionId: s.sessionId, since: -1 })).view.qKey;
    const now = Date.now();
    ok(gas.call('observe', {
      deviceToken: scan.deviceToken, sessionId: s.sessionId, deviceId: 'd', qKey, sentAt: now,
      obs: Object.entries(map).map(([card, answer]) => ({ card: Number(card), answer, t: now })),
    }));
    ok(gas.call('command', { teacherToken: t, sessionId: s.sessionId, cmd: 'close' }));
  });
  ok(gas.call('command', { teacherToken: t, sessionId: s.sessionId, cmd: 'end' }));
  return s.sessionId;
}

function classWithSet(gas) {
  const t = signIn(gas);
  const { classId } = ok(gas.call('createClassFromRoster', { teacherToken: t, sectionKey: 'SEC-CHEM-5' }));
  const set = ok(gas.call('saveSet', {
    teacherToken: t, set: { title: 'Atoms' },
    questions: [
      { text: 'Smallest unit?', A: 'Atom', B: 'Cell', C: 'Molecule', correct: 'A' },
      { text: 'Proton charge?', A: 'Negative', B: 'Positive', C: 'None', correct: 'B' },
      { text: 'Fun?', A: 'Yes', B: 'No' },
    ],
  }));
  return { t, classId, setId: set.set.setId };
}

describe('reports', () => {
  test('session report: totals, per-question results, most common wrong answer, student grid', () => {
    const gas = bootGas();
    const { t, classId, setId } = classWithSet(gas);
    const sessionId = runSession(gas, t, classId, setId, [
      { 1: 'A', 2: 'A', 3: 'C', 4: 'C' }, // 2 right of 4
      { 1: 'B', 2: 'A', 3: 'B' }, // 2 right of 3
      { 1: 'A', 2: 'B' }, // no correct answer
    ]);
    const { report } = ok(gas.call('getSessionReport', { teacherToken: t, sessionId }));
    assert.equal(report.session.setTitle, 'Atoms');
    assert.equal(report.session.className, 'Chemistry · Period 5');
    assert.equal(report.totals.questions, 3);
    assert.equal(report.totals.students, 24);
    assert.equal(report.totals.correctPct, 57.1, '4 right of 7 judged answers');
    assert.deepEqual(report.questions.map((q) => [q.text, q.pctCorrect, q.answered]), [['Smallest unit?', 50, 4], ['Proton charge?', 66.7, 3], ['Fun?', null, 2]]);
    assert.deepEqual(plain(report.questions[0].topWrong), { letter: 'C', count: 2, text: 'Molecule' });
    const card1 = report.students.find((s) => s.card === 1);
    assert.deepEqual(plain(card1.answers), ['A', 'B', 'A']);
    assert.equal(card1.pct, 100);
    assert.ok(card1.name.length > 2);
    assert.deepEqual(plain(report.students.find((s) => s.card === 5).answers), ['', '', '']);
  });

  test('raw responses (long CSV) carry question numbers and names; other teachers and live sessions are refused', () => {
    const gas = bootGas();
    const { t, classId, setId } = classWithSet(gas);
    const sessionId = runSession(gas, t, classId, setId, [{ 1: 'A', 2: 'C' }, { 1: 'B' }]);
    const { rows } = ok(gas.call('getSessionResponses', { teacherToken: t, sessionId }));
    assert.deepEqual(rows.map((r) => [r.question, r.card, r.answer, r.correct]), [[1, '1', 'A', 'true'], [1, '2', 'C', 'false'], [2, '1', 'B', 'true']]);
    assert.ok(rows[0].student);
    fails(gas.call('getSessionReport', { teacherToken: signIn(gas, OTHER_TEACHER), sessionId }), 'NOT_FOUND');
    const live = ok(gas.call('startSession', { teacherToken: t, classId, setId }));
    fails(gas.call('getSessionReport', { teacherToken: t, sessionId: live.sessionId }), 'NOT_READY');
  });

  test('class report: a trend point per session, students lowest first, cards that are rarely read', () => {
    const gas = bootGas();
    const { t, classId, setId } = classWithSet(gas);
    // Card 3 never shows up across 6 questions; everyone else answers.
    const all = (letter) => Object.fromEntries(Array.from({ length: 24 }, (_, i) => [i + 1, letter]).filter(([c]) => c !== 3));
    runSession(gas, t, classId, setId, [all('A'), all('B'), all('A')]);
    runSession(gas, t, classId, setId, [{ ...all('C'), 1: 'A' }, all('B'), all('A')]);
    const r = ok(gas.call('classReport', { teacherToken: t, classId }));
    assert.deepEqual(r.trend.map((p) => p.correctPct), [100, 52.2], 'session 2: 24 right of 46 judged answers');
    assert.deepEqual([r.students[0].card, r.students[0].pct], [2, 75], 'lowest first (3 of 4), ties by card number');
    assert.deepEqual([r.students.at(-1).card, r.students.at(-1).pct], [3, null], 'a student with no answers has no score and sorts last');
    assert.deepEqual(r.cardHealth.map((c) => [c.card, c.asked, c.read]), [[3, 6, 0]]);
    fails(gas.call('classReport', { teacherToken: signIn(gas, OTHER_TEACHER), classId }), 'NOT_FOUND');
  });

  test('reports for sessions saved before summaries carried question text fall back to the set', () => {
    const gas = bootGas();
    const report = gas.ctx.sessionReport_(
      { sessionId: 'S1', startedAt: '', endedAt: '', status: 'ended' },
      { v: 1, total: 2, questions: [{ id: 'q1', index: 0, correct: 'A', counts: { A: 1, B: 1, C: 0, D: 0 }, answered: 2, right: 1 }], students: { k1: 'A', k2: 'B' } },
      { k1: { name: 'Ann A.', card: 1 }, k2: { name: 'Bo B.', card: 2 } },
      { className: 'Bio', setTitle: 'Set' },
      { q1: { text: 'From the set', A: 'yes', B: 'no' } },
    );
    assert.equal(report.questions[0].text, 'From the set');
    assert.equal(report.questions[0].topWrong.text, 'no');
  });
});

describe('admin overview', () => {
  test('admins only; aggregates without student names; card health by class and card number', () => {
    const gas = bootGas();
    const { t, classId, setId } = classWithSet(gas);
    const all = Object.fromEntries(Array.from({ length: 23 }, (_, i) => [i + 2, 'A'])); // card 1 never answers
    runSession(gas, t, classId, setId, [all, all, all]);
    runSession(gas, t, classId, setId, [all, all]);
    fails(gas.call('adminOverview', { teacherToken: t }), 'FORBIDDEN');
    const r = ok(gas.call('adminOverview', { teacherToken: signIn(gas, ADMIN) }));
    assert.equal(r.totals.sessionsThisWeek, 2);
    assert.equal(r.totals.questionsThisWeek, 5);
    assert.equal(r.totals.activeTeachers30, 1);
    assert.equal(r.weeks.length, 12);
    assert.equal(r.weeks.at(-1).sessions, 2);
    assert.deepEqual(r.teachers.map((x) => [x.email, x.sessions, x.questions]), [[TEACHER, 2, 5]]);
    assert.deepEqual(r.cardHealth.map((c) => [c.className, c.card, c.read]), [['Chemistry · Period 5', 1, 0]]);
    const names = ok(gas.call('getClass', { teacherToken: t, classId })).students.map((s) => s.displayName);
    const json = JSON.stringify(r);
    for (const n of names) assert.ok(!json.includes(`"${n}`), `student name ${n} leaked into the admin overview`);
  });

  test('roster check from the admin page', () => {
    const gas = bootGas();
    fails(gas.call('adminRosterCheck', { teacherToken: signIn(gas), email: TEACHER }), 'FORBIDDEN');
    const r = ok(gas.call('adminRosterCheck', { teacherToken: signIn(gas, ADMIN), email: TEACHER }));
    assert.match(r.report.verdict, /finds 2 section/);
  });
});
