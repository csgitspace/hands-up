// Home: start a session, the phone scanner box, classes, question sets, recent sessions.

import { teacherApi } from '../auth.js';
import { esc, busy, toast, openDialog, fmtWhen, plural } from './ui.js';
import { phoneScannerHtml, bindPhoneScanner } from './phone-scanner.js';

const SET_TAB_KEY = 'handsup.setTab';

export async function renderHome(el, teacher) {
  el.innerHTML = `<p class="muted">Loading your classes and question sets…</p>`;
  const [classes, sets, sessions] = await Promise.all([teacherApi('listClasses'), teacherApi('listSets'), teacherApi('listSessions')]);
  const mySets = sets.sets.filter((s) => s.mine);
  const live = sessions.sessions.filter((s) => s.status === 'live');

  el.innerHTML = `
    <div class="home-grid">
     <div class="home-hero stack">
      ${live.map((s) => `<div class="callout"><strong>Session in progress:</strong> ${esc(s.className)} · ${esc(s.setTitle)}
        <a class="btn small" style="margin-left:10px" href="control.html?s=${encodeURIComponent(s.sessionId)}">Open control screen</a></div>`).join('')}

      <section class="card hero">
        <p class="eyebrow">Start a session</p>
        <h2>Hi ${esc((teacher.name || '').split(' ')[0] || 'there')}, ready for a quick check?</h2>
        ${classes.classes.length ? `
        <div class="row" style="margin-top:12px">
          <label class="field" style="flex:1 1 220px">Class<select id="selClass">${classes.classes.map((c) => `<option value="${esc(c.classId)}">${esc(classLabel(c))}</option>`).join('')}</select></label>
          <label class="field" style="flex:1 1 220px">Questions<select id="selSet">
            ${sets.sets.filter((s) => s.questions).map((s) => `<option value="${esc(s.setId)}">${esc(s.title)} (${s.questions})${s.mine ? '' : ' · district'}</option>`).join('')}
            <option value="">Quick questions only (no set)</option>
          </select></label>
          <button class="btn go" id="btnStart" type="button">Start session</button>
        </div>` : '<p style="margin:8px 0 0">Add a class below to get started.</p>'}
      </section>
     </div>

     <aside class="card phone-scanner" aria-label="Use your phone as the scanner">${phoneScannerHtml(teacher)}</aside>

     <div class="home-rest stack">
      <div class="cols">
        <section class="card">
          <div class="card-head"><h2>My classes</h2>
            <div class="row"><button class="btn small" id="btnRoster" type="button">Add from my roster</button>
            <button class="btn small secondary" id="btnPaste" type="button">Paste a class list</button>
            <a class="btn small secondary" href="cards.html">Print cards</a></div></div>
          ${classes.classes.length ? `<ul class="list">${classes.classes.map((c) => `
            <li><a class="item" href="#/class/${esc(c.classId)}"><span><span class="title">${esc(c.name)}</span>
              <span class="sub">${c.period ? `Period ${esc(c.period)} · ` : ''}${plural(c.students, 'student')}</span></span><span aria-hidden="true">›</span></a></li>`).join('')}</ul>`
            : '<p class="empty">No classes yet. Add your sections from the roster, or paste a list of names.</p>'}
        </section>

        <section class="card">
          <div class="card-head"><h2>Question sets</h2>
            <div class="row"><div class="tabs" role="tablist">
              <button type="button" role="tab" data-tab="mine">Mine</button><button type="button" role="tab" data-tab="district">District</button></div>
              <a class="btn small" href="#/set/new">New set</a></div></div>
          <div id="setList"></div>
        </section>
      </div>

      <section class="card">
        <div class="card-head"><h2>Recent sessions</h2></div>
        ${sessions.sessions.length ? `<div style="overflow-x:auto"><table class="data"><thead><tr><th>When</th><th>Class</th><th>Questions</th><th class="num">Asked</th><th>Status</th></tr></thead><tbody>
          ${sessions.sessions.map((s) => `<tr><td>${esc(fmtWhen(s.startedAt))}</td><td>${esc(s.className)}</td><td>${esc(s.setTitle)}</td><td class="num">${s.questions || '–'}</td>
            <td>${s.status === 'live' ? `<a href="control.html?s=${encodeURIComponent(s.sessionId)}">Live · open</a>` : s.status === 'ended' && s.questions ? `<a href="#/report/${esc(s.sessionId)}">Report</a>` : `<span class="chip">${esc(s.status)}</span>`}</td></tr>`).join('')}
          </tbody></table></div>` : '<p class="empty">Sessions you run will appear here, each with a report.</p>'}
      </section>
     </div>
    </div>`;
  bindPhoneScanner(el);

  const renderSets = (tab) => {
    try { localStorage.setItem(SET_TAB_KEY, tab); } catch { /* not remembered */ }
    el.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    const list = tab === 'mine' ? mySets : sets.sets.filter((s) => !s.mine);
    el.querySelector('#setList').innerHTML = list.length
      ? `<ul class="list">${list.map((s) => `<li><a class="item" href="#/set/${esc(s.setId)}"><span><span class="title">${esc(s.title)}</span>
          <span class="sub">${plural(s.questions, 'question')}${s.shared === 'district' && s.mine ? ' · shared with district' : ''}${s.mine ? '' : ` · ${esc(s.owner)}`}</span></span><span aria-hidden="true">›</span></a></li>`).join('')}</ul>`
      : `<p class="empty">${tab === 'mine' ? 'No question sets yet. Make one, or paste questions you already have.' : 'No one has shared a set with the district yet.'}</p>`;
  };
  let tab = 'mine';
  try { tab = localStorage.getItem(SET_TAB_KEY) || 'mine'; } catch { /* default */ }
  renderSets(tab);
  el.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => renderSets(b.dataset.tab)));

  const start = el.querySelector('#btnStart');
  if (start) {
    start.addEventListener('click', () => busy(start, async () => {
      const r = await teacherApi('startSession', { classId: el.querySelector('#selClass').value, setId: el.querySelector('#selSet').value || null });
      location.href = `control.html?s=${encodeURIComponent(r.sessionId)}`;
    }, 'Starting…'));
  }
  el.querySelector('#btnRoster').addEventListener('click', () => rosterDialog(() => renderHome(el, teacher)));
  el.querySelector('#btnPaste').addEventListener('click', () => pasteClassDialog());
}

function classLabel(c) {
  return `${c.name}${c.period ? ` · Period ${c.period}` : ''} (${c.students})`;
}

async function rosterDialog(onDone) {
  const d = openDialog('<h2>Add classes from your roster</h2><p class="muted">Loading your sections…</p>');
  let sections;
  let lastSync = null;
  try {
    ({ sections, lastSync } = await teacherApi('rosterSections'));
  } catch (err) {
    d.querySelector('.dlg').innerHTML = `<h2>Add classes from your roster</h2><div class="callout bad">${esc(err.message)}</div>
      <p>You can still paste a list of names instead.</p><div class="dlg-actions"><button class="btn" data-close type="button">Close</button></div>`;
    d.querySelector('[data-close]').onclick = () => d.close();
    return;
  }
  d.querySelector('.dlg').innerHTML = `<h2>Add classes from your roster</h2>
    <p class="muted">Students are numbered 1, 2, 3… in alphabetical order. You can change card numbers afterwards.</p>
    ${sections.length ? `<ul class="list">${sections.map((s) => `<li><label class="item" style="cursor:pointer">
      <span class="check"><input type="checkbox" value="${esc(s.sectionKey)}" ${s.classId ? 'disabled checked' : ''}>
      <span><span class="title">${esc(s.title)}</span><span class="sub"> · ${s.period ? `Period ${esc(s.period)} · ` : ''}${plural(s.students, 'student')}${s.room ? ` · Room ${esc(s.room)}` : ''}${s.classId ? ' · already added' : ''}</span></span></span></label></li>`).join('')}</ul>`
      : `<div class="callout">No sections in the district roster list you as the teacher.
          <ul style="margin:8px 0 0;padding-left:20px">
            <li>The roster is copied from eSchoolData each night${lastSync && (lastSync.finished || lastSync.started) ? ` (last copied ${esc(fmtWhen(lastSync.finished || lastSync.started))})` : ''}. If you were just assigned to a section, check back tomorrow.</li>
            <li>A section only appears once it has students enrolled.</li>
            <li>If neither applies, ask the technology office to check that your email in eSchoolData matches your Google account.</li>
          </ul></div>
        <p>You can paste a class list in the meantime.</p>`}
    <div class="dlg-actions"><button class="btn secondary" data-close type="button">Cancel</button><button class="btn" id="btnAddSections" type="button">Add selected</button></div>`;
  d.querySelector('[data-close]').onclick = () => d.close();
  const add = d.querySelector('#btnAddSections');
  add.onclick = () => busy(add, async () => {
    const keys = [...d.querySelectorAll('input[type=checkbox]:checked:not(:disabled)')].map((i) => i.value);
    if (!keys.length) { d.close(); return; }
    for (const sectionKey of keys) await teacherApi('createClassFromRoster', { sectionKey });
    d.close();
    toast(`Added ${plural(keys.length, 'class')}.`, 'ok');
    onDone();
  }, 'Adding…');
}

/** "First Last", "Last, First" or "First Middle Last" per line. */
export function parseNames(text) {
  return String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    if (l.includes(',')) {
      const [last, first] = l.split(',').map((x) => x.trim());
      return { first, last };
    }
    const parts = l.split(/\s+/);
    return parts.length === 1 ? { first: parts[0], last: '' } : { first: parts.slice(0, -1).join(' '), last: parts[parts.length - 1] };
  });
}

function pasteClassDialog() {
  const d = openDialog(`<h2>Paste a class list</h2>
    <div class="form-grid"><label class="field">Class name<input id="pcName" placeholder="e.g. Biology"></label>
    <label class="field">Period<input id="pcPeriod" placeholder="optional"></label>
    <label class="field wide">Students, one per line (First Last, or Last, First)<textarea id="pcNames" rows="10" placeholder="Ava Adler&#10;Brooks, Ben"></textarea></label></div>
    <p class="muted" id="pcCount">Cards are numbered in the order you paste.</p>
    <div class="dlg-actions"><button class="btn secondary" data-close type="button">Cancel</button><button class="btn" id="btnPasteSave" type="button">Create class</button></div>`);
  const names = d.querySelector('#pcNames');
  names.addEventListener('input', () => {
    const n = parseNames(names.value).length;
    d.querySelector('#pcCount').textContent = n > 40 ? `${n} names: card sets go up to 40.` : `${plural(n, 'student')}, numbered 1–${n || 1} in this order.`;
  });
  const save = d.querySelector('#btnPasteSave');
  save.onclick = () => busy(save, async () => {
    const r = await teacherApi('createClass', { name: d.querySelector('#pcName').value, period: d.querySelector('#pcPeriod').value, students: parseNames(names.value) });
    d.close();
    location.hash = `#/class/${r.classId}`;
  }, 'Creating…');
}
