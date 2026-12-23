/**
 * Hands Up: question import from a CSV file, a Google Sheet, or a Google Form quiz.
 *
 * An import only returns a preview (questions + warnings); nothing is saved until the teacher saves
 * the set. Sheets and Forms are read as the service account, so the teacher shares the file with
 * it first. Safety: only rows that parse as questions are ever returned (a sheet without a
 * Question column yields nothing), the district's own sheets are refused, and when Google says
 * who can open a file, the teacher must be one of them.
 *
 * Column names are matched loosely, so Kahoot and Quizizz spreadsheet templates import as-is:
 * Question / A-D (or "Answer 1"-"Answer 4", "Option 1"-"Option 4") / Correct (a letter, 1-4, or
 * the text of the right choice).
 */

var IMPORT_MAX_QUESTIONS = 300;
var IMPORT_FIELDS = [
  ['A', ['a', 'choice a', 'option a', 'answer a', 'answer 1', 'choice 1', 'option 1']],
  ['B', ['b', 'choice b', 'option b', 'answer b', 'answer 2', 'choice 2', 'option 2']],
  ['C', ['c', 'choice c', 'option c', 'answer c', 'answer 3', 'choice 3', 'option 3']],
  ['D', ['d', 'choice d', 'option d', 'answer d', 'answer 4', 'choice 4', 'option 4']],
  ['extra', ['e', 'choice e', 'option e', 'answer e', 'answer 5', 'choice 5', 'option 5', 'answer 6', 'option 6']],
  ['text', ['question', 'question text', 'prompt', 'stem', 'q']],
  ['correct', ['correct', 'correct answer', 'correct answers', 'answer', 'key', 'answer key']],
  ['tag', ['tag', 'standard', 'topic']],
];

function normHeader_(h) {
  return str_(h).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Column index per field for a header row, or null if it doesn't look like a question table. */
function importColumns_(header) {
  var cols = {};
  header.forEach(function (h, i) {
    var n = normHeader_(h);
    if (!n) return;
    for (var f = 0; f < IMPORT_FIELDS.length; f++) {
      var field = IMPORT_FIELDS[f][0];
      if (cols[field] !== undefined && field !== 'extra') continue;
      var hit = IMPORT_FIELDS[f][1].some(function (a) { return n === a || n.indexOf(a + ' ') === 0; });
      if (hit) {
        if (field === 'extra') (cols.extra = cols.extra || []).push(i);
        else cols[field] = i;
        return;
      }
    }
  });
  return cols.text !== undefined && cols.A !== undefined && cols.B !== undefined ? cols : null;
}

function correctLetter_(raw, q) {
  var v = str_(raw);
  if (!v) return { letter: '' };
  var first = v.split(/[,;|]/)[0].trim();
  var multiple = first !== v;
  var letter = '';
  if (/^[a-d]$/i.test(first)) letter = first.toUpperCase();
  else if (/^[1-4]$/.test(first)) letter = 'ABCD'.charAt(Number(first) - 1);
  else {
    ['A', 'B', 'C', 'D'].forEach(function (L) { if (!letter && q[L] && q[L].toLowerCase() === v.toLowerCase()) letter = L; });
  }
  return { letter: letter, multiple: multiple, unknown: !letter };
}

/** Turn spreadsheet-style rows into questions. The header may sit below a title row or two. */
function rowsToQuestions_(rows) {
  var warnings = [];
  var cols = null;
  var start = 0;
  for (var h = 0; h < Math.min(rows.length, 10) && !cols; h++) {
    cols = importColumns_(rows[h]);
    start = h + 1;
  }
  if (!cols) throw apiError_('BAD_IMPORT', 'No question table found. The first row needs column headings such as Question, A, B, C, D and Correct.');

  var questions = [];
  var skipped = { choices: 0, tooMany: 0 };
  for (var r = start; r < rows.length; r++) {
    var row = rows[r];
    var cell = function (i) { return i === undefined ? '' : clip_(row[i], 1000); };
    var q = { text: cell(cols.text), A: clip_(cell(cols.A), 300), B: clip_(cell(cols.B), 300), C: clip_(cell(cols.C), 300), D: clip_(cell(cols.D), 300), correct: '', tag: clip_(cell(cols.tag), 100) };
    if (!q.text && !q.A && !q.B) continue; // blank row
    var line = r + 1;
    if ((cols.extra || []).some(function (i) { return str_(row[i]); })) {
      skipped.tooMany++;
      warnings.push('Row ' + line + ' has more than four choices. Cards only have A to D, so it was skipped.');
      continue;
    }
    if (!q.text || !q.A || !q.B || (!q.C && q.D)) {
      skipped.choices++;
      warnings.push('Row ' + line + ' needs question text and at least choices A and B, so it was skipped.');
      continue;
    }
    var c = correctLetter_(cell(cols.correct), q);
    q.correct = c.letter && q[c.letter] ? c.letter : '';
    if (c.multiple && q.correct) warnings.push('Row ' + line + ' lists more than one correct answer; kept ' + q.correct + '.');
    else if (c.unknown && str_(cell(cols.correct))) warnings.push('Row ' + line + ': couldn\'t tell which choice "' + clip_(cell(cols.correct), 40) + '" means, so no correct answer was set.');
    questions.push(q);
    if (questions.length >= IMPORT_MAX_QUESTIONS) {
      warnings.push('Stopped at ' + IMPORT_MAX_QUESTIONS + ' questions.');
      break;
    }
  }
  return { questions: questions, warnings: warnings.slice(0, 50) };
}

/** Form quiz -> questions. Multiple-choice and dropdown items only; up to four choices each. */
function formToQuestions_(form) {
  var warnings = [];
  var questions = [];
  var other = 0;
  var anyCorrect = false;
  form.getItems().forEach(function (item) {
    var type = item.getType();
    var mc = type === FormApp.ItemType.MULTIPLE_CHOICE ? item.asMultipleChoiceItem() : type === FormApp.ItemType.LIST ? item.asListItem() : null;
    if (!mc) {
      if (type !== FormApp.ItemType.SECTION_HEADER && type !== FormApp.ItemType.PAGE_BREAK && type !== FormApp.ItemType.IMAGE && type !== FormApp.ItemType.VIDEO) other++;
      return;
    }
    var choices = mc.getChoices();
    var title = clip_(item.getTitle(), 1000);
    if (choices.length > 4) {
      warnings.push('"' + clip_(title, 50) + '" has ' + choices.length + ' choices; cards only have A to D, so it was skipped.');
      return;
    }
    if (choices.length < 2 || !title) return;
    var q = { text: title, A: '', B: '', C: '', D: '', correct: '', tag: '' };
    choices.forEach(function (ch, i) {
      var L = 'ABCD'.charAt(i);
      q[L] = clip_(ch.getValue(), 300);
      if (!q.correct && ch.isCorrectAnswer()) q.correct = L;
    });
    if (q.correct) anyCorrect = true;
    questions.push(q);
  });
  if (other) warnings.push('Skipped ' + other + ' question' + (other === 1 ? '' : 's') + ' that aren\'t multiple choice.');
  if (questions.length && !anyCorrect) warnings.push('No correct answers came across. Turn on "Make this a quiz" in the form and set an answer key, or mark them here.');
  return { questions: questions.slice(0, IMPORT_MAX_QUESTIONS), warnings: warnings };
}

function serviceEmail_() {
  return Session.getEffectiveUser().getEmail();
}

function importInfo_() {
  return { ok: true, serviceEmail: serviceEmail_() };
}

/** Throw unless this teacher is among the people Google says can open the file (when it says). */
function checkCanOpen_(teacher, people) {
  if (!people) return;
  var emails = people.map(function (u) { try { return str_(u.getEmail()).toLowerCase(); } catch (e) { return ''; } });
  if (emails.indexOf(teacher.email) < 0) throw apiError_('FORBIDDEN', 'You can only import files you own or can open yourself.');
}

function fileUnavailable_() {
  return apiError_('NO_ACCESS', 'Hands Up can\'t open that file yet. Share it with ' + serviceEmail_() + ' (Viewer for a Sheet, Editor for a Form), then try again.');
}

function importFromUrl_(teacher, url) {
  url = str_(url);
  var internal = [prop_('ROSTER_SHEET_ID', ''), prop_('DATA_SHEET_ID', '')];
  readTable_('Config').forEach(function (r) { if (r.key.indexOf('responsesSheet:') === 0) internal.push(r.value); });

  var sheetM = /\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/.exec(url);
  if (sheetM) {
    if (internal.indexOf(sheetM[1]) >= 0) throw apiError_('FORBIDDEN', 'That file can\'t be imported.');
    var ss;
    try { ss = SpreadsheetApp.openById(sheetM[1]); } catch (e) { throw fileUnavailable_(); }
    var people = null;
    try { people = [ss.getOwner()].concat(ss.getEditors(), ss.getViewers()).filter(Boolean); } catch (e) { people = null; }
    checkCanOpen_(teacher, people);
    var gid = /[#&?]gid=(\d+)/.exec(url);
    var sh = (gid && ss.getSheets().filter(function (s) { return String(s.getSheetId()) === gid[1]; })[0]) || ss.getSheets()[0];
    var rows = Math.min(sh.getLastRow(), IMPORT_MAX_QUESTIONS + 20);
    var colsN = Math.min(sh.getLastColumn(), 26);
    if (rows < 2 || colsN < 3) throw apiError_('BAD_IMPORT', 'That sheet is empty.');
    var out = rowsToQuestions_(sh.getRange(1, 1, rows, colsN).getValues());
    out.source = { type: 'sheet', title: ss.getName() + (ss.getSheets().length > 1 ? ' · ' + sh.getName() : '') };
    return out;
  }

  if (/\/forms\/d\/e\//.test(url) || /forms\.gle\//.test(url)) {
    throw apiError_('BAD_IMPORT', 'That is the link students use to take the form. Open the form for editing and copy the address from the browser bar instead (it ends in /edit).');
  }
  var formM = /\/forms\/d\/([a-zA-Z0-9_-]{20,})/.exec(url);
  if (formM) {
    var form;
    try { form = FormApp.openById(formM[1]); } catch (e) { throw fileUnavailable_(); }
    var editors = null;
    try { editors = form.getEditors(); } catch (e) { editors = null; }
    checkCanOpen_(teacher, editors);
    var fq = formToQuestions_(form);
    fq.source = { type: 'form', title: form.getTitle() };
    return fq;
  }
  throw apiError_('BAD_IMPORT', 'Paste the link to a Google Sheet or a Google Form.');
}

/** msg: {url} for a Google Sheet or Form, or {csv} with the text of a CSV file. */
function importPreview_(teacher, msg) {
  var out;
  if (msg.csv !== undefined) {
    var text = String(msg.csv || '');
    if (!text.trim()) throw apiError_('BAD_IMPORT', 'That file is empty.');
    var rows;
    try { rows = Utilities.parseCsv(text.replace(/^﻿/, '')); } catch (e) { throw apiError_('BAD_IMPORT', 'That file could not be read as CSV.'); }
    out = rowsToQuestions_(rows);
    out.source = { type: 'csv', title: clip_(msg.fileName, 120) || 'CSV file' };
  } else {
    out = importFromUrl_(teacher, msg.url);
  }
  if (!out.questions.length && !out.warnings.length) out.warnings.push('No questions were found.');
  return { ok: true, source: out.source, questions: out.questions, warnings: out.warnings };
}
