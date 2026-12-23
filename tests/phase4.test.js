// Phase 4 backend: session recovery from checkpoints, reopen, response de-duplication, retention purge.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { bootGas, signIn, TEACHER, ADMIN } from '../tools/gas/fixtures.mjs';

const ok = (r) => { assert.equal(r.ok, true, `${r.code}: ${r.message}`); return r; };
const fails = (r, code) => { assert.equal(r.ok, false); assert.equal(r.code, code, r.message); return r; };

function live() {
  const gas = bootGas();
  const t = signIn(gas, TEACHER);
  const { classId } = ok(gas.call('createClassFromRoster', { teacherToken: t, sectionKey: 'SEC-CHEM-5' }));
  const set = ok(gas.call('saveSet', {
    teacherToken: t, set: { title: 'Atoms' },
    questions: [{ text: 'Q1', A: 'a', B: 'b', correct: 'A' }, { text: 'Q2', A: 'a', B: 'b', correct: 'B' }],
  }));
  const s = ok(gas.call('startSession', { teacherToken: t, classId, setId: set.set.setId }));
  const scan = ok(gas.call('join', { code: s.joinCode, role: 'scan' }));
  const present = ok(gas.call('join', { code: s.joinCode, role: 'present' }));
  const cmd = (c, args, who = { teacherToken: t }) => ok(gas.call('command', { ...who, sessionId: s.sessionId, cmd: c, args }));
  const view = (who = { teacherToken: t }) => ok(gas.call('poll', { ...who, sessionId: s.sessionId, since: -1 })).view;
  const observe = (obs) => {
    const qKey = view({ deviceToken: scan.deviceToken }).qKey;
    const now = Date.now();
    return ok(gas.call('observe', { deviceToken: scan.deviceToken, sessionId: s.sessionId, deviceId: 'd', qKey, sentAt: now, obs: obs.map(([card, answer]) => ({ card, answer, t: now })) }));
  };
  /** Lose the live state the way a cache eviction would (sign-ins survive). */
  const evict = () => { for (const k of [...gas.cache.keys()]) if (k.startsWith('sess:') || k.startsWith('join:')) gas.cache.delete(k); };
  /** Pretend the current question closed `ms` ago (to get past the grace window without waiting). */
  const ageClose = (ms) => {
    const key = `sess:${s.sessionId}`;
    const e = gas.cache.get(key);
    const st = JSON.parse(e.v);
    st.closedAt -= ms;
    e.v = JSON.stringify(st);
  };
  return { gas, t, s, scan, present, cmd, view, observe, evict, ageClose };
}

describe('session recovery', () => {
  test('a session whose live state is evicted is rebuilt from its checkpoint, mid-question, for every role', () => {
    const L = live();
    L.cmd('next');
    L.observe([[1, 'A'], [2, 'B']]);
    L.cmd('close'); // checkpoint includes these answers
    const before = L.view();
    L.evict();
    const p = L.view({ deviceToken: L.present.deviceToken });
    assert.equal(p.status, 'question_closed');
    assert.equal(p.answered, 2);
    assert.ok(p.v > before.v, 'clients see a new version and refresh');
    assert.equal(L.view().question.text, 'Q1');
    assert.equal(ok(L.gas.call('join', { code: L.s.joinCode, role: 'scan' })).sessionId, L.s.sessionId, 'the join code works again');
    L.cmd('reveal');
    assert.equal(L.cmd('next').view.question.text, 'Q2', 'commands carry on');
  });

  test('ending a session removes its checkpoint', () => {
    const L = live();
    const keys = () => Object.keys(L.gas.props).filter((k) => k.startsWith(`ckpt:${L.s.sessionId}`));
    assert.ok(keys().length >= 2, 'meta + at least one chunk');
    L.cmd('end');
    assert.deepEqual(keys(), []);
    L.evict();
    fails(L.gas.call('poll', { teacherToken: L.t, sessionId: L.s.sessionId, since: -1 }), 'SESSION_NOT_FOUND');
  });

  test('a session abandoned overnight is finished off, not resumed', () => {
    const L = live();
    L.cmd('next');
    L.observe([[1, 'A']]);
    L.cmd('close');
    const meta = JSON.parse(L.gas.props[`ckpt:${L.s.sessionId}`]);
    meta.at -= 13 * 3600 * 1000;
    L.gas.props[`ckpt:${L.s.sessionId}`] = JSON.stringify(meta);
    L.evict();
    assert.equal(L.view({ deviceToken: L.present.deviceToken }).status, 'ended');
    const row = L.gas.spreadsheets.get(L.gas.props.DATA_SHEET_ID).getSheetByName('Sessions').data[1];
    assert.equal(row[6], 'ended');
    assert.equal(JSON.parse(row[8]).questions[0].answered, 1);
    assert.equal(Object.keys(L.gas.props).filter((k) => k.startsWith('ckpt:')).length, 0);
  });

  test('long sessions are checkpointed in chunks that stay under the 9 KB property limit', () => {
    const L = live();
    const st = JSON.parse(L.gas.cache.get(`sess:${L.s.sessionId}`).v);
    st.history = Array.from({ length: 120 }, (_, i) => ({ id: `q${i}`, index: i, quick: false, correct: 'A', ans: 'AB'.repeat(20) }));
    L.gas.ctx.writeCheckpoint_(st);
    const chunks = Object.entries(L.gas.props).filter(([k]) => k.startsWith(`ckpt:${L.s.sessionId}:`));
    assert.ok(chunks.length > 3);
    for (const [, v] of chunks) assert.ok(Buffer.byteLength(v, 'utf8') < 9000);
    assert.equal(L.gas.ctx.readCheckpoint_(L.s.sessionId).history.length, 120);
  });

  test('abandoned checkpoints are pruned when a new session starts', () => {
    const L = live();
    const meta = JSON.parse(L.gas.props[`ckpt:${L.s.sessionId}`]);
    meta.at -= 3 * 24 * 3600 * 1000;
    L.gas.props[`ckpt:${L.s.sessionId}`] = JSON.stringify(meta);
    const classId = ok(L.gas.call('listClasses', { teacherToken: L.t })).classes[0].classId;
    ok(L.gas.call('startSession', { teacherToken: L.t, classId }));
    assert.equal(Object.keys(L.gas.props).filter((k) => k.startsWith(`ckpt:${L.s.sessionId}`)).length, 0);
  });
});

describe('reopen', () => {
  test('a closed or revealed question reopens with its answers kept; the iPad remote can reopen', () => {
    const L = live();
    L.cmd('next');
    L.observe([[1, 'A']]);
    L.cmd('close');
    assert.equal(L.cmd('reopen', null, { deviceToken: L.scan.deviceToken }).view.status, 'question_open');
    L.observe([[2, 'B']]);
    assert.equal(L.view().answered, 2);
    L.cmd('reveal');
    assert.equal(L.cmd('reopen').view.status, 'question_open');
    fails(L.gas.call('command', { deviceToken: L.present.deviceToken, sessionId: L.s.sessionId, cmd: 'reopen' }), 'FORBIDDEN');
  });

  test('reopening a saved question replaces its result instead of adding a second one', () => {
    const L = live();
    L.cmd('next');
    L.observe([[1, 'B'], [2, 'B']]);
    L.cmd('close');
    L.ageClose(5000);
    L.cmd('reveal'); // saved now (past the grace window)
    L.cmd('reopen');
    L.observe([[1, 'A']]); // card 1 changes its mind
    L.cmd('close');
    L.ageClose(5000);
    L.cmd('reveal'); // saved again
    L.cmd('end');
    const row = L.gas.spreadsheets.get(L.gas.props.DATA_SHEET_ID).getSheetByName('Sessions').data[1];
    const summary = JSON.parse(row[8]);
    assert.equal(summary.questions.length, 1, 'one entry for the reopened question');
    assert.deepEqual([summary.questions[0].answered, summary.questions[0].right], [2, 1]);
    const { rows } = ok(L.gas.call('getSessionResponses', { teacherToken: L.t, sessionId: L.s.sessionId }));
    assert.deepEqual(rows.map((r) => [r.card, r.answer]), [['1', 'A'], ['2', 'B']], 'latest answer per student, no duplicates');
  });
});

describe('retention purge', () => {
  function pastYearSession() {
    const L = live();
    L.cmd('next');
    L.observe([[1, 'A'], [2, 'B']]);
    L.cmd('end');
    // Move the session into 2024-25 and give that year its own Responses file.
    const sessions = L.gas.spreadsheets.get(L.gas.props.DATA_SHEET_ID).getSheetByName('Sessions');
    sessions.data[1][4] = '2025-03-10T15:00:00.000Z';
    const old = L.gas.createSpreadsheet('Hands Up Responses 2024-25');
    old.getSheets()[0].setName('Responses');
    old.getSheetByName('Responses').data.push(['sessionId'], ['x'], ['y'], ['z']);
    L.gas.spreadsheets.get(L.gas.props.DATA_SHEET_ID).getSheetByName('Config').data.push(['responsesSheet:2024-25', old.getId()]);
    return { ...L, old, admin: signIn(L.gas, ADMIN) };
  }

  test('status lists each school year; only admins see it', () => {
    const L = pastYearSession();
    fails(L.gas.call('retentionStatus', { teacherToken: L.t }), 'FORBIDDEN');
    const r = ok(L.gas.call('retentionStatus', { teacherToken: L.admin }));
    const y = r.years.find((x) => x.year === '2024-25');
    assert.deepEqual([y.sessions, y.withStudentDetail, y.responseRows, y.current, y.purgedAt], [1, 1, 3, false, '']);
    assert.equal(r.years.find((x) => x.current).year, r.currentYear);
  });

  test('purge needs the typed confirmation and a past year; it keeps per-question results', () => {
    const L = pastYearSession();
    fails(L.gas.call('retentionPurge', { teacherToken: L.t, year: '2024-25', confirm: 'DELETE 2024-25' }), 'FORBIDDEN');
    fails(L.gas.call('retentionPurge', { teacherToken: L.admin, year: '2024-25', confirm: 'delete' }), 'BAD_REQUEST');
    const current = ok(L.gas.call('retentionStatus', { teacherToken: L.admin })).currentYear;
    fails(L.gas.call('retentionPurge', { teacherToken: L.admin, year: current, confirm: `DELETE ${current}` }), 'BAD_REQUEST');

    const r = ok(L.gas.call('retentionPurge', { teacherToken: L.admin, year: '2024-25', confirm: 'DELETE 2024-25' }));
    assert.deepEqual([r.sessions, r.responseRows], [1, 3]);
    assert.equal(L.old.getSheetByName('Responses').getLastRow(), 1, 'header kept, rows gone');
    const { report } = ok(L.gas.call('getSessionReport', { teacherToken: L.t, sessionId: L.s.sessionId }));
    assert.deepEqual(report.students, []);
    assert.ok(report.purged);
    assert.deepEqual([report.questions[0].answered, report.questions[0].right], [2, 1], 'per-question counts survive');
    assert.ok(ok(L.gas.call('retentionStatus', { teacherToken: L.admin })).years.find((x) => x.year === '2024-25').purgedAt);
  });
});
