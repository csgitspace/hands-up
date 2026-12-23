// Admin overview: usage, cards that are rarely read, recent errors, and the roster check.
// Aggregates only: the server never sends student names here.

import { teacherApi } from '../auth.js';
import { esc, busy, fmtWhen, plural, openDialog, toast } from './ui.js';
import { columns } from './charts.js';

const pct = (v) => (v === null || v === undefined ? '–' : `${Math.round(v)}%`);
const shortDate = (ymd) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString([], { month: 'short', day: 'numeric' });
};

export async function renderAdmin(el) {
  el.innerHTML = '<p class="muted">Loading the overview…</p>';
  const r = await teacherApi('adminOverview');
  const t = r.totals;
  el.innerHTML = `
    <a class="back" href="#/">‹ Home</a>
    <div class="page-head"><div><p class="eyebrow">Admin</p><h1>Hands Up overview</h1>
      <p class="muted" style="margin:4px 0 0">Usage across the district. Counts only: no student names appear on this page.</p></div></div>

    <div class="kpis">
      <div class="kpi"><div class="k">Active teachers</div><div class="v">${t.activeTeachers30}</div><div class="s">ran a session in the last 30 days</div></div>
      <div class="kpi"><div class="k">Sessions this week</div><div class="v">${t.sessionsThisWeek}</div><div class="s">since Monday</div></div>
      <div class="kpi"><div class="k">Questions this week</div><div class="v">${t.questionsThisWeek}</div><div class="s">asked with cards</div></div>
      <div class="kpi"><div class="k">Participation</div><div class="v">${pct(t.participationPct30)}</div><div class="s">average, last 30 days</div></div>
    </div>

    <section class="card" style="margin-top:18px">
      <div class="card-head"><h2>Sessions per week</h2><button class="btn small secondary" id="btnWeeksTable" type="button" aria-expanded="false">Show as table</button></div>
      <div id="weeks"></div>
      <div id="weeksTable" class="hidden" style="overflow-x:auto;margin-top:10px"><table class="data">
        <thead><tr><th>Week of</th><th class="num">Sessions</th><th class="num">Questions</th><th class="num">Participation</th></tr></thead>
        <tbody>${r.weeks.map((w) => `<tr><td>${esc(shortDate(w.week))}</td><td class="num">${w.sessions}</td><td class="num">${w.questions}</td><td class="num">${pct(w.participationPct)}</td></tr>`).join('')}</tbody>
      </table></div>
    </section>

    <section class="card" style="margin-top:18px">
      <h2>Teachers</h2>
      ${r.teachers.length ? `<div style="overflow-x:auto"><table class="data">
        <thead><tr><th>Teacher</th><th class="num">Sessions (30 days)</th><th class="num">Sessions (all)</th><th class="num">Questions</th><th class="num">Participation</th><th>Last session</th></tr></thead>
        <tbody>${r.teachers.map((x) => `<tr><td>${esc(x.name)}<div class="muted" style="font-size:.8rem">${esc(x.email)}</div></td><td class="num">${x.sessions30}</td><td class="num">${x.sessions}</td>
          <td class="num">${x.questions}</td><td class="num">${pct(x.participationPct)}</td><td>${esc(fmtWhen(x.lastSession))}</td></tr>`).join('')}</tbody>
      </table></div>` : '<p class="empty">No sessions yet.</p>'}
    </section>

    <section class="card" style="margin-top:18px">
      <h2>Cards to check</h2>
      <p class="muted" style="margin-top:0">Cards read on fewer than 60% of questions over a class's last five sessions. The card may be damaged, glossy or missing, or the student isn't holding it up. A reprint usually fixes it.</p>
      ${r.cardHealth.length ? `<div style="overflow-x:auto"><table class="data">
        <thead><tr><th>Teacher</th><th>Class</th><th class="num">Card</th><th class="num">Read</th></tr></thead>
        <tbody>${r.cardHealth.map((c) => `<tr><td>${esc(c.teacher)}</td><td>${esc(c.className)}</td><td class="num"><strong>${c.card ?? '–'}</strong></td>
          <td class="num">${c.read} of ${c.asked} (${pct(c.pct)})</td></tr>`).join('')}</tbody>
      </table></div>` : '<p class="empty">Every card is reading well.</p>'}
    </section>

    <section class="card" style="margin-top:18px">
      <h2>Roster check</h2>
      <p class="muted" style="margin-top:0">Why a teacher does or doesn't see sections under "Add from my roster".</p>
      <div class="row"><label class="field" style="flex:1 1 280px">Staff email<input id="inRosterEmail" type="email" placeholder="name@royhart.org"></label>
        <button class="btn" id="btnRosterCheck" type="button">Check</button></div>
      <div id="rosterResult" style="margin-top:12px"></div>
    </section>

    <section class="card" style="margin-top:18px">
      <h2>End of school year</h2>
      <p class="muted" style="margin-top:0">District policy: remove each student's individual answers after the school year ends, and keep the summaries. Clearing a past year keeps every session's class and per-question results, so trends and reports still work, but removes the student grids and the raw responses. This can't be undone.</p>
      <div id="retention"><p class="muted">Loading…</p></div>
    </section>

    <section class="card" style="margin-top:18px">
      <h2>Recent errors</h2>
      ${r.errors.length ? `<div style="overflow-x:auto"><table class="data">
        <thead><tr><th>When</th><th>Action</th><th>Who</th><th>Message</th></tr></thead>
        <tbody>${r.errors.map((e) => `<tr><td style="white-space:nowrap">${esc(fmtWhen(e.timestamp))}</td><td>${esc(e.action)}</td><td>${esc(e.actor)}</td>
          <td class="mono" style="max-width:520px;overflow-wrap:anywhere">${esc(e.message.split('\n')[0])}</td></tr>`).join('')}</tbody>
      </table></div>` : '<p class="empty">No errors logged.</p>'}
    </section>`;

  columns(el.querySelector('#weeks'), r.weeks.map((w) => ({
    label: shortDate(w.week),
    value: w.sessions,
    tip: [`Week of ${shortDate(w.week)}`, `${plural(w.questions, 'question')} asked`, `${pct(w.participationPct)} participation`],
  })), { name: 'Sessions' });

  const tableBtn = el.querySelector('#btnWeeksTable');
  tableBtn.addEventListener('click', () => {
    const table = el.querySelector('#weeksTable');
    const show = table.classList.toggle('hidden') === false;
    tableBtn.textContent = show ? 'Hide table' : 'Show as table';
    tableBtn.setAttribute('aria-expanded', String(show));
  });

  const check = el.querySelector('#btnRosterCheck');
  const run = () => busy(check, async () => {
    const { report: x } = await teacherApi('adminRosterCheck', { email: el.querySelector('#inRosterEmail').value });
    const list = (items) => (items && items.length ? `<ul style="margin:4px 0 0;padding-left:20px">${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : ' none');
    el.querySelector('#rosterResult').innerHTML = `
      <div class="callout ${x.roster.sectionsForThisTeacher.length ? '' : 'warn'}"><strong>${esc(x.verdict)}</strong></div>
      <table class="data" style="margin-top:8px"><tbody>
        <tr><td>On the Staff tab</td><td>${x.staff.onStaffTab ? `yes, ${esc(x.staff.name)} (${esc(x.staff.role)})` : 'no'}${x.admin ? ' · admin' : ''}${x.allowList ? ' · allow-list' : ''}</td></tr>
        <tr><td>Sections found</td><td>${list(x.roster.sectionsForThisTeacher)}</td></tr>
        <tr><td>Classes in Enrollments with no students yet</td><td>${list(x.roster.enrolledClassIdsWithNoStudents)}</td></tr>
        <tr><td>Roster last copied from eSchoolData</td><td>${x.lastSync ? `${esc(fmtWhen(x.lastSync.finished || x.lastSync.started))} (${esc(x.lastSync.result)})` : 'unknown'}</td></tr>
        ${x.rosterSyncNote ? `<tr><td>Roster Sync note</td><td>${esc(x.rosterSyncNote)}</td></tr>` : ''}
      </tbody></table>`;
  }, 'Checking…');
  check.addEventListener('click', run);
  el.querySelector('#inRosterEmail').addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });
  loadRetention(el.querySelector('#retention'));
}

async function loadRetention(box) {
  let r;
  try {
    r = await teacherApi('retentionStatus');
  } catch (err) {
    box.innerHTML = `<p class="callout bad">${esc(err.message)}</p>`;
    return;
  }
  if (!r.years.length) {
    box.innerHTML = '<p class="empty">No sessions yet.</p>';
    return;
  }
  box.innerHTML = `<div style="overflow-x:auto"><table class="data">
    <thead><tr><th>School year</th><th class="num">Sessions</th><th class="num">With student answers</th><th class="num">Saved responses</th><th></th></tr></thead>
    <tbody>${r.years.map((y) => `<tr><td><strong>${esc(y.year)}</strong></td><td class="num">${y.sessions}</td><td class="num">${y.withStudentDetail}</td><td class="num">${y.responseRows}</td>
      <td>${y.current ? '<span class="chip">Current year</span>'
        : y.purgedAt && !y.withStudentDetail && !y.responseRows ? `<span class="chip ok">Cleared ${esc(fmtWhen(y.purgedAt))}</span>`
        : `<button class="btn small danger" type="button" data-purge="${esc(y.year)}">Clear student answers…</button>`}</td></tr>`).join('')}</tbody>
  </table></div>`;
  box.querySelectorAll('[data-purge]').forEach((b) => b.addEventListener('click', () => purgeDialog(b.dataset.purge, () => loadRetention(box))));
}

function purgeDialog(year, done) {
  const phrase = `DELETE ${year}`;
  const d = openDialog(`<h2>Clear ${esc(year)} student answers</h2>
    <p>This removes every student's individual answers from the ${esc(year)} school year: the student grids in reports and the saved responses spreadsheet. Class and per-question results stay.</p>
    <p class="callout bad">This can't be undone.</p>
    <label class="field">Type <strong>${esc(phrase)}</strong> to confirm<input id="inPhrase" autocomplete="off"></label>
    <div class="dlg-actions"><button class="btn secondary" data-close type="button">Cancel</button><button class="btn danger" id="btnPurge" type="button" disabled>Clear student answers</button></div>`);
  const input = d.querySelector('#inPhrase');
  const go = d.querySelector('#btnPurge');
  input.addEventListener('input', () => { go.disabled = input.value.trim() !== phrase; });
  go.addEventListener('click', () => busy(go, async () => {
    const r = await teacherApi('retentionPurge', { year, confirm: input.value.trim() });
    d.close();
    toast(`Cleared ${year}: student answers removed from ${plural(r.sessions, 'session')} and ${plural(r.responseRows, 'saved response')}.`, 'ok');
    done();
  }, 'Clearing…'));
  input.focus();
}
