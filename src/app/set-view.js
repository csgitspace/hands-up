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
        <button class="btn secondary" id="btnPasteQ" type="button">Import questions…</button></div>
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
    el.querySelector('#btnPasteQ').addEventListener('click', importDialog);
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

  /**
   * Import: paste text (parsed here), or a CSV file / Google Sheet / Google Form (parsed by the
   * server). Every route ends in the same preview; nothing is saved until the set is saved.
   */
  const importDialog = () => {
    const d = openDialog(`<h2>Import questions</h2>
      <div class="tabs" role="tablist" style="margin-bottom:12px">
        <button type="button" role="tab" data-src="paste" aria-selected="true">Paste</button>
        <button type="button" role="tab" data-src="csv">CSV file</button>
        <button type="button" role="tab" data-src="link">Google Sheet or Form</button></div>
      <div data-pane="paste">
        <p class="muted" style="margin-top:0">One question, then its choices on their own lines. Put * before the correct choice.</p>
        <textarea id="pasteText" rows="9" placeholder="1. What is the powerhouse of the cell?&#10;A) Nucleus&#10;*B) Mitochondria&#10;C) Ribosome"></textarea></div>
      <div data-pane="csv" class="hidden">
        <p class="muted" style="margin-top:0">Columns: <strong>Question, A, B, C, D, Correct</strong> (Correct can be a letter, 1-4, or the right choice's text). Kahoot and Quizizz spreadsheet templates work too.</p>
        <input type="file" id="csvFile" accept=".csv,text/csv"></div>
      <div data-pane="link" class="hidden">
        <p class="muted" style="margin-top:0" id="shareNote">First share the Sheet or Form with the Hands Up account…</p>
        <div class="row"><label class="field" style="flex:1 1 320px">Link to the Sheet or Form (the address you see while editing it)<input id="linkUrl" type="url" placeholder="https://docs.google.com/…"></label>
          <button class="btn secondary" id="btnFetch" type="button">Preview</button></div></div>
      <div id="importPreview" style="margin-top:12px"></div>
      <div class="dlg-actions"><button class="btn secondary" data-close type="button">Cancel</button><button class="btn" id="btnImportAdd" type="button" disabled>Add questions</button></div>`);
    const add = d.querySelector('#btnImportAdd');
    const preview = d.querySelector('#importPreview');
    let found = [];

    const show = ({ questions: qs, warnings = [], errors = [], source }) => {
      found = qs;
      add.disabled = !qs.length;
      add.textContent = qs.length ? `Add ${plural(qs.length, 'question')}` : 'Add questions';
      preview.innerHTML =
        (source ? `<p class="muted" style="margin:0 0 6px">From <strong>${esc(source.title)}</strong>: ${plural(qs.length, 'question')}.</p>` : '') +
        errors.map((e) => `<div class="callout bad" style="margin:6px 0">${esc(e)}</div>`).join('') +
        warnings.map((w) => `<div class="callout warn" style="margin:6px 0">${esc(w)}</div>`).join('') +
        qs.slice(0, 50).map((q, i) => `<div class="preview-q">${i + 1}. ${esc(q.text)}<br>${LETTERS.filter((L) => q[L]).map((L) => (q.correct === L ? `<b>${L}) ${esc(q[L])} ✓</b>` : `${L}) ${esc(q[L])}`)).join(' &nbsp; ')}</div>`).join('') +
        (qs.length > 50 ? `<p class="muted">…and ${qs.length - 50} more.</p>` : '');
    };
    const fail = (err) => show({ questions: [], errors: [err.message] });

    d.querySelectorAll('[data-src]').forEach((tab) => tab.addEventListener('click', () => {
      d.querySelectorAll('[data-src]').forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
      d.querySelectorAll('[data-pane]').forEach((p) => p.classList.toggle('hidden', p.dataset.pane !== tab.dataset.src));
      show({ questions: [] });
      if (tab.dataset.src === 'link' && !d.dataset.info) {
        d.dataset.info = '1';
        teacherApi('importInfo').then((r) => {
          d.querySelector('#shareNote').innerHTML = `First, share the file with <strong>${esc(r.serviceEmail)}</strong>: as a <strong>Viewer</strong> for a Sheet, or an <strong>Editor</strong> for a Form (Google requires editor access to read a quiz's answer key). For a Form, turn on <em>Make this a quiz</em> and set the answer key so the correct answers come across.`;
        }, () => {});
      }
    }));

    d.querySelector('#pasteText').addEventListener('input', (e) => {
      const p = parseQuestions(e.target.value);
      show({ questions: p.questions, errors: p.errors.map((x) => `Line ${x.line}: ${x.message}`) });
    });
    d.querySelector('#csvFile').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (file.size > 200000) { fail(new Error('That file is too large (200 KB at most).')); return; }
      preview.innerHTML = '<p class="muted">Reading…</p>';
      try { show(await teacherApi('importPreview', { csv: await file.text(), fileName: file.name })); } catch (err) { fail(err); }
    });
    const fetchBtn = d.querySelector('#btnFetch');
    const fetchLink = () => busy(fetchBtn, async () => {
      preview.innerHTML = '<p class="muted">Opening the file…</p>';
      try { show(await teacherApi('importPreview', { url: d.querySelector('#linkUrl').value })); } catch (err) { fail(err); }
    }, 'Opening…');
    fetchBtn.addEventListener('click', fetchLink);
    d.querySelector('#linkUrl').addEventListener('keydown', (e) => { if (e.key === 'Enter') fetchLink(); });

    add.onclick = () => {
      const empty = questions.length === 1 && !questions[0].text && !questions[0].A;
      questions = (empty ? [] : questions).concat(found.map((q) => ({ ...blank(), text: q.text, A: q.A, B: q.B, C: q.C, D: q.D, correct: q.correct, tag: q.tag || '' })));
      d.close();
      markDirty();
      render();
      toast(`Added ${plural(found.length, 'question')}. Save the set to keep them.`, 'ok');
    };
  };

  render();
}
