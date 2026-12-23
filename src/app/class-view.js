// Class editor: names, card numbers, add/deactivate students, refresh from roster, print a card list.

import { teacherApi } from '../auth.js';
import { esc, busy, toast, plural } from './ui.js';
import { parseNames } from './home.js';
import { compressNumbers } from '../cards/sheets.js';

const MAX_CARDS = 40;

export async function renderClass(el, classId) {
  const data = await teacherApi('getClass', { classId });
  let cls = data.class;
  let students = data.students.map((s) => ({ ...s }));
  let dirty = false;
  let swapFrom = null; // index of the student whose card is being swapped

  const markDirty = () => {
    dirty = true;
    el.querySelector('#btnSave').classList.remove('secondary');
  };
  window.onbeforeunload = () => (dirty ? true : undefined);

  const conflicts = () => {
    const seen = {};
    const bad = new Set();
    for (const s of students) {
      if (!s.active) continue;
      const n = Number(s.cardNumber);
      if (!(n >= 1 && n <= MAX_CARDS && Number.isInteger(n))) bad.add(n);
      if (seen[n]) bad.add(n);
      seen[n] = true;
    }
    return bad;
  };
  const nextFree = () => {
    const used = new Set(students.filter((s) => s.active).map((s) => Number(s.cardNumber)));
    for (let n = 1; n <= MAX_CARDS; n++) if (!used.has(n)) return n;
    return null;
  };

  const render = () => {
    const bad = conflicts();
    const active = students.filter((s) => s.active).sort((a, b) => a.cardNumber - b.cardNumber);
    const inactive = students.filter((s) => !s.active);
    const swapping = swapFrom !== null ? students[swapFrom] : null;
    const title = `${cls.name}${cls.period ? ` · Period ${cls.period}` : ''}`;
    const half = Math.ceil(active.length / 2);
    el.innerHTML = `
      <div class="screen-only">
      <a class="back" href="#/">‹ Home</a>
      <div class="page-head">
        <div><p class="eyebrow">Class</p><h1>${esc(cls.name)}${cls.period ? ` <span class="muted" style="font-size:1.1rem">· Period ${esc(cls.period)}</span>` : ''}</h1>
          <p class="muted" style="margin:4px 0 0">${plural(active.length, 'student')} · ${cls.source === 'roster' ? 'from the roster' : 'entered by hand'}</p></div>
        <div class="row">
          <button class="btn ${dirty ? '' : 'secondary'}" id="btnSave" type="button">Save changes</button>
          ${cls.source === 'roster' ? '<button class="btn secondary" id="btnRefresh" type="button">Update from roster</button>' : ''}
          <a class="btn secondary" href="cards.html?n=${encodeURIComponent(compressNumbers(active.map((s) => Number(s.cardNumber)).filter(Boolean)))}&for=${encodeURIComponent(title)}">Print cards</a>
          <button class="btn secondary" id="btnPrint" type="button">Print card list</button>
        </div>
      </div>

      <section class="card" style="margin-bottom:18px">
        <div class="form-grid"><label class="field">Class name<input id="inName" value="${esc(cls.name)}"></label>
        <label class="field">Period<input id="inPeriod" value="${esc(cls.period)}"></label></div>
      </section>

      <section class="card">
        <div class="card-head"><h2>Card numbers</h2><span class="muted">Each student keeps their number all year. Use <strong>Swap</strong>, or type a new number.</span></div>
        ${bad.size ? `<div class="callout bad">Fix card ${[...bad].join(', ')}: each active student needs a different number from 1 to ${MAX_CARDS}.</div>` : ''}
        ${swapping ? `<div class="callout">Swapping card ${esc(swapping.cardNumber)} (${esc(swapping.displayName)}): choose <strong>Swap here</strong> on another student. <button class="btn small secondary" id="btnSwapCancel" type="button">Cancel</button></div>` : ''}
        <div style="overflow-x:auto"><table class="data students">
          <thead><tr><th style="width:90px">Card</th><th>First name</th><th style="width:140px">Last initial</th><th style="width:110px">Active</th><th style="width:190px"></th></tr></thead>
          <tbody>${active.concat(inactive).map((s) => {
            const i = students.indexOf(s);
            return `<tr class="${s.active ? '' : 'inactive'}"${i === swapFrom ? ' style="outline:3px solid var(--purple);outline-offset:-3px"' : ''}>
              <td><input type="number" min="1" max="${MAX_CARDS}" data-i="${i}" data-k="cardNumber" value="${esc(s.cardNumber ?? '')}" aria-label="Card number" ${s.active ? '' : 'disabled'} style="${bad.has(Number(s.cardNumber)) && s.active ? 'border-color:var(--bad)' : ''}"></td>
              <td><input data-i="${i}" data-k="displayName" value="${esc(s.displayName)}" aria-label="First name"></td>
              <td><input data-i="${i}" data-k="lastInitial" value="${esc(s.lastInitial)}" aria-label="Last initial"></td>
              <td><label class="check"><input type="checkbox" data-i="${i}" data-k="active" ${s.active ? 'checked' : ''}> ${s.active ? 'Active' : 'Left'}</label></td>
              <td>${s.active ? `<span class="row" style="gap:6px;flex-wrap:nowrap">
                <button class="btn small secondary" data-swap="${i}" type="button" ${i === swapFrom ? 'disabled' : ''}>${swapping && i !== swapFrom ? 'Swap here' : 'Swap'}</button>
                <a class="btn small secondary" href="cards.html?n=${esc(s.cardNumber)}" title="Print a replacement for card ${esc(s.cardNumber)}">Reprint</a></span>` : ''}</td></tr>`;
          }).join('')}</tbody></table></div>
        <div class="row" style="margin-top:14px">
          <label class="field" style="flex:1 1 260px">Add a student (First Last)<input id="inNew" placeholder="e.g. Jordan Lee"></label>
          <button class="btn secondary" id="btnAdd" type="button">Add</button>
        </div>
      </section>

      <p style="margin-top:24px"><button class="btn small danger" id="btnArchive" type="button">Archive this class</button>
        <span class="muted" style="font-size:.85rem">Hides it from your list. Past sessions are kept.</span></p>
      </div>

      <section class="print-only class-list">
        <div class="pl-head"><img src="assets/roy-hart-logo.png" alt=""><div><div class="pl-brand">Hands Up · Roy-Hart</div>
          <h1>${esc(title)}</h1><div class="muted">Card list · ${esc(new Date().toLocaleDateString([], { year: 'numeric', month: 'long', day: 'numeric' }))}</div></div></div>
        <table class="data"><thead><tr><th>Card</th><th>Student</th><th>Card</th><th>Student</th></tr></thead><tbody>
          ${Array.from({ length: half }, (_, r) => [active[r], active[r + half]].map((s) => (s ? `<td class="card-no">${esc(s.cardNumber)}</td><td>${esc(s.displayName)} ${esc(s.lastInitial)}${s.lastInitial ? '.' : ''}</td>` : '<td></td><td></td>')).join('')).map((cells) => `<tr>${cells}</tr>`).join('')}
        </tbody></table>
        <p class="muted" style="margin-top:14px">Keep this list with you: it is the only thing that links a card number to a student.</p>
      </section>`;

    el.querySelectorAll('input[data-i]').forEach((input) => {
      input.addEventListener(input.type === 'checkbox' ? 'change' : 'input', () => {
        const s = students[Number(input.dataset.i)];
        const k = input.dataset.k;
        if (k === 'active') {
          s.active = input.checked;
          if (s.active && (!s.cardNumber || conflicts().size)) s.cardNumber = nextFree() ?? s.cardNumber;
          markDirty();
          render();
          return;
        }
        s[k] = k === 'cardNumber' ? (input.value === '' ? '' : Number(input.value)) : input.value;
        markDirty();
        if (k === 'cardNumber') {
          const warn = conflicts();
          el.querySelectorAll('input[data-k=cardNumber]').forEach((x) => { x.style.borderColor = warn.has(Number(x.value)) ? 'var(--bad)' : ''; });
        }
      });
      if (input.dataset.k === 'cardNumber') input.addEventListener('change', render);
    });

    el.querySelectorAll('[data-swap]').forEach((b) => b.addEventListener('click', () => {
      const i = Number(b.dataset.swap);
      if (swapFrom === null) {
        swapFrom = i;
      } else {
        const a = students[swapFrom];
        const c = students[i];
        [a.cardNumber, c.cardNumber] = [c.cardNumber, a.cardNumber];
        swapFrom = null;
        markDirty();
        toast(`Swapped: ${a.displayName} is now card ${a.cardNumber}, ${c.displayName} is card ${c.cardNumber}. Save to keep it.`);
      }
      render();
    }));
    const cancel = el.querySelector('#btnSwapCancel');
    if (cancel) cancel.addEventListener('click', () => { swapFrom = null; render(); });

    el.querySelector('#inName').addEventListener('input', markDirty);
    el.querySelector('#inPeriod').addEventListener('input', markDirty);

    const addOne = () => {
      const [p] = parseNames(el.querySelector('#inNew').value);
      if (!p) return;
      const n = nextFree();
      if (!n) { toast(`All ${MAX_CARDS} card numbers are in use.`, 'bad'); return; }
      students.push({ studentKey: '', displayName: p.first || p.last, lastInitial: p.last ? p.last.charAt(0).toUpperCase() : '', cardNumber: n, active: true });
      markDirty();
      render();
      el.querySelector('#inNew').focus();
    };
    el.querySelector('#btnAdd').addEventListener('click', addOne);
    el.querySelector('#inNew').addEventListener('keydown', (e) => { if (e.key === 'Enter') addOne(); });

    const save = el.querySelector('#btnSave');
    save.addEventListener('click', () => busy(save, async () => {
      if (conflicts().size) throw new Error('Fix the highlighted card numbers first.');
      const r = await teacherApi('updateClass', {
        classId, name: el.querySelector('#inName').value, period: el.querySelector('#inPeriod').value,
        students: students.map((s) => ({ studentKey: s.studentKey, displayName: s.displayName, lastInitial: s.lastInitial, cardNumber: s.cardNumber, active: s.active })),
      });
      cls = r.class;
      students = r.students.map((s) => ({ ...s }));
      dirty = false;
      render();
      toast('Saved.', 'ok');
    }, 'Saving…'));

    const refresh = el.querySelector('#btnRefresh');
    if (refresh) {
      refresh.addEventListener('click', () => busy(refresh, async () => {
        if (dirty && !confirm('Updating from the roster discards unsaved changes. Continue?')) return;
        const r = await teacherApi('refreshClassFromRoster', { classId });
        cls = r.class;
        students = r.students.map((s) => ({ ...s }));
        dirty = false;
        render();
        toast(r.added || r.removed ? `Roster update: ${plural(r.added, 'student')} added, ${r.removed} marked as left. Nobody else's card changed.` : 'Already up to date.', 'ok');
      }, 'Updating…'));
    }

    el.querySelector('#btnPrint').addEventListener('click', () => window.print());
    const archive = el.querySelector('#btnArchive');
    archive.addEventListener('click', () => busy(archive, async () => {
      if (!confirm(`Archive ${cls.name}?`)) return;
      await teacherApi('archiveClass', { classId });
      dirty = false;
      location.hash = '#/';
    }));
  };
  render();
}
