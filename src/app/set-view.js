// Question set editor: questions with A-D choices and a correct answer, reorder, paste import.

import { teacherApi } from '../auth.js';
import { parseQuestions } from '../sets/parse.js';
import { esc, busy, toast, openDialog, plural } from './ui.js';

const LETTERS = ['A', 'B', 'C', 'D'];
const blank = () => ({ questionId: '', text: '', A: '', B: '', C: '', D: '', correct: '' });

export async function renderSet(el, setId) {
  let set;
  let questions;
  if (setId === 'new') {
    set = { setId: '', title: '', tags: '', shared: 'private', mine: true };
    questions = [blank()];
  } else {
    const r = await teacherApi('getSet', { setId });
    set = r.set;
    questions = r.questions;
  }
  const readonly = !set.mine;
  let dirty = false;
  const markDirty = () => {
    dirty = true;
    const b = el.querySelector('#btnSave');
    if (b) b.classList.remove('secondary');
  };
  window.onbeforeunload = () => (dirty ? true : undefined);

  const questionHtml = (q, i) => `
    <div class="q-card" data-q="${i}">
      <div class="q-head"><span class="q-num">Question ${i + 1}</span>
        ${readonly ? '' : `<span class="q-tools">
          <button class="btn secondary" data-act="up" type="button" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button>
          <button class="btn secondary" data-act="down" type="button" ${i === questions.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button>
          <button class="btn secondary" data-act="remove" type="button" aria-label="Delete question">Delete</button></span>`}</div>
      <textarea data-k="text" rows="2" placeholder="Question" aria-label="Question ${i + 1} text" ${readonly ? 'readonly' : ''}>${esc(q.text)}</textarea>
      <div class="choices">${LETTERS.map((L) => `
        <div class="choice ${q.correct === L ? 'correct' : ''}"><span class="letter">${L}</span>
          <input type="text" data-k="${L}" value="${esc(q[L])}" placeholder="${L === 'C' || L === 'D' ? 'optional' : `Choice ${L}`}" aria-label="Choice ${L}" ${readonly ? 'readonly' : ''}>
          <input type="radio" name="correct${i}" value="${L}" ${q.correct === L ? 'checked' : ''} ${readonly ? 'disabled' : ''} title="Mark ${L} correct" aria-label="${L} is correct"></div>`).join('')}
      </div>
    </div>`;

  const render = () => {
    el.innerHTML = `
      <a class="back" href="#/">‹ Home</a>
      <div class="page-head">
        <div><p class="eyebrow">Question set${readonly ? ' · shared by ' + esc(set.owner) : ''}</p><h1>${esc(set.title || 'New question set')}</h1>
          <p class="muted" style="margin:4px 0 0">${plural(questions.length, 'question')}. Mark the correct answer with the circle on the right of each choice.</p></div>
        <div class="row">
          ${readonly ? '' : `<button class="btn ${dirty ? '' : 'secondary'}" id="btnSave" type="button">Save set</button>`}
          ${set.setId ? `<button class="btn secondary" id="btnDup" type="button">${readonly ? 'Copy to my sets' : 'Duplicate'}</button>` : ''}
        </div>
      </div>
      ${readonly ? '<div class="callout">This set belongs to another teacher. Copy it to your sets to change it.</div>' : ''}
      <section class="card ${readonly ? 'readonly' : ''}" style="margin-bottom:18px">
        <div class="form-grid">
          <label class="field">Title<input id="inTitle" value="${esc(set.title)}" ${readonly ? 'readonly' : ''} placeholder="e.g. Cell structure quiz"></label>
          <label class="field">Tags (optional)<input id="inTags" value="${esc(set.tags)}" ${readonly ? 'readonly' : ''} placeholder="e.g. Unit 3, NGSS LS1"></label>
          <label class="field">Sharing<select id="selShared" ${readonly ? 'disabled' : ''}>
            <option value="private" ${set.shared !== 'district' ? 'selected' : ''}>Only me</option>
            <option value="district" ${set.shared === 'district' ? 'selected' : ''}>Share with the district (others can copy it)</option></select></label>
        </div>
      </section>
      <div class="${readonly ? 'readonly' : ''}" id="qList">${questions.map(questionHtml).join('')}</div>
      ${readonly ? '' : `<div class="row" style="margin-top:16px">
        <button class="btn secondary" id="btnAddQ" type="button">+ Question</button>
        <button class="btn secondary" id="btnAddTF" type="button">+ True / False</button>
        <button class="btn secondary" id="btnPasteQ" type="button">Paste questions…</button></div>
      ${set.setId ? '<p style="margin-top:28px"><button class="btn small danger" id="btnDelete" type="button">Delete this set</button></p>' : ''}`}`;

    if (!readonly) bindEditor();
    const dup = el.querySelector('#btnDup');
    if (dup) {
      dup.addEventListener('click', () => busy(dup, async () => {
        if (dirty && !confirm('Duplicate the saved version? Unsaved changes stay here.')) return;
        const r = await teacherApi('duplicateSet', { setId: set.setId });
        toast('Copied to your sets.', 'ok');
        dirty = false;
        location.hash = `#/set/${r.set.setId}`;
      }, 'Copying…'));
    }
  };

  const bindEditor = () => {
    el.querySelector('#inTitle').addEventListener('input', (e) => { set.title = e.target.value; markDirty(); });
    el.querySelector('#inTags').addEventListener('input', (e) => { set.tags = e.target.value; markDirty(); });
    el.querySelector('#selShared').addEventListener('change', (e) => { set.shared = e.target.value; markDirty(); });
    el.querySelectorAll('.q-card').forEach((card) => {
      const i = Number(card.dataset.q);
      card.querySelectorAll('[data-k]').forEach((input) => input.addEventListener('input', () => { questions[i][input.dataset.k] = input.value; markDirty(); }));
      card.querySelectorAll('input[type=radio]').forEach((r) => r.addEventListener('change', () => {
        questions[i].correct = r.value;
        card.querySelectorAll('.choice').forEach((c, j) => c.classList.toggle('correct', LETTERS[j] === r.value));
        markDirty();
      }));
      card.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
        const act = b.dataset.act;
        if (act === 'remove') {
          if ((questions[i].text || questions[i].A) && !confirm(`Delete question ${i + 1}?`)) return;
          questions.splice(i, 1);
        } else {
          const j = act === 'up' ? i - 1 : i + 1;
          [questions[i], questions[j]] = [questions[j], questions[i]];
        }
        markDirty();
        render();
      }));
    });
    el.querySelector('#btnAddQ').addEventListener('click', () => { questions.push(blank()); markDirty(); render(); focusLast(); });
    el.querySelector('#btnAddTF').addEventListener('click', () => { questions.push({ ...blank(), A: 'True', B: 'False' }); markDirty(); render(); focusLast(); });
    el.querySelector('#btnPasteQ').addEventListener('click', pasteDialog);
    const save = el.querySelector('#btnSave');
    save.addEventListener('click', () => busy(save, async () => {
      const keep = questions.filter((q) => q.text || q.A || q.B || q.C || q.D);
      const r = await teacherApi('saveSet', { set: { setId: set.setId, title: set.title, tags: set.tags, shared: set.shared }, questions: keep });
      dirty = false;
      toast('Saved.', 'ok');
      if (!set.setId) {
        location.hash = `#/set/${r.set.setId}`;
        return;
      }
      set = r.set;
      questions = r.questions;
      render();
    }, 'Saving…'));
    const del = el.querySelector('#btnDelete');
    if (del) {
      del.addEventListener('click', () => busy(del, async () => {
        if (!confirm(`Delete "${set.title}" for good?`)) return;
        await teacherApi('deleteSet', { setId: set.setId });
        dirty = false;
        location.hash = '#/';
      }));
    }
  };

  const focusLast = () => {
    const cards = el.querySelectorAll('.q-card textarea');
    if (cards.length) cards[cards.length - 1].focus();
  };

  const pasteDialog = () => {
    const d = openDialog(`<h2>Paste questions</h2>
      <p class="muted">One question, then its choices on their own lines. Put * before the correct choice.</p>
      <textarea id="pasteText" rows="10" placeholder="1. What is the powerhouse of the cell?&#10;A) Nucleus&#10;*B) Mitochondria&#10;C) Ribosome"></textarea>
      <div id="pastePreview" style="margin-top:10px"></div>
      <div class="dlg-actions"><button class="btn secondary" data-close type="button">Cancel</button><button class="btn" id="btnPasteAdd" type="button" disabled>Add questions</button></div>`);
    const text = d.querySelector('#pasteText');
    const add = d.querySelector('#btnPasteAdd');
    let parsed = { questions: [], errors: [] };
    text.addEventListener('input', () => {
      parsed = parseQuestions(text.value);
      add.disabled = !parsed.questions.length;
      add.textContent = parsed.questions.length ? `Add ${plural(parsed.questions.length, 'question')}` : 'Add questions';
      d.querySelector('#pastePreview').innerHTML =
        parsed.errors.map((e) => `<div class="callout bad" style="margin:6px 0">Line ${e.line}: ${esc(e.message)}</div>`).join('') +
        parsed.questions.slice(0, 50).map((q, i) => `<div class="preview-q">${i + 1}. ${esc(q.text)}<br>${LETTERS.filter((L) => q[L]).map((L) => (q.correct === L ? `<b>${L}) ${esc(q[L])} ✓</b>` : `${L}) ${esc(q[L])}`)).join(' &nbsp; ')}</div>`).join('');
    });
    add.onclick = () => {
      const empty = questions.length === 1 && !questions[0].text && !questions[0].A;
      questions = (empty ? [] : questions).concat(parsed.questions.map((q) => ({ ...blank(), ...q })));
      d.close();
      markDirty();
      render();
      toast(`Added ${plural(parsed.questions.length, 'question')}. Save the set to keep them.`, 'ok');
    };
  };

  render();
}
