/**
 * Hands Up: Sheets I/O.
 *
 * Tables live in one spreadsheet (Script Property DATA_SHEET_ID), created by setup(). Responses
 * roll to their own spreadsheet each school year (Config key "responsesSheet:<year>") so the main
 * file stays far from the 10-million-cell limit.
 *
 * Every cell is stored as text: columns are formatted "@" and appends use RAW input, so values
 * round-trip exactly. Callers convert numbers and booleans. Always batch: one read per table, one
 * write per change.
 */

var TABLES = {
  Config: ['key', 'value'],
  Teachers: ['email', 'name', 'createdAt', 'lastLogin', 'role'],
  Classes: ['classId', 'teacherEmail', 'name', 'period', 'schoolYear', 'source', 'sectionKey', 'archived', 'createdAt'],
  ClassStudents: ['classId', 'studentKey', 'displayName', 'lastInitial', 'cardNumber', 'active'],
  QuestionSets: ['setId', 'ownerEmail', 'title', 'tags', 'createdAt', 'updatedAt', 'shared'],
  Questions: ['questionId', 'setId', 'order', 'text', 'A', 'B', 'C', 'D', 'correct', 'imageFileId', 'tag', 'notes'],
  Sessions: ['sessionId', 'classId', 'setId', 'teacherEmail', 'startedAt', 'endedAt', 'status', 'joinCode', 'summaryJSON'],
  Errors: ['timestamp', 'action', 'code', 'message', 'actor'],
};

var RESPONSES_COLUMNS = ['sessionId', 'questionId', 'cardNumber', 'studentKey', 'answer', 'correct', 'firstSeenAt', 'finalAt'];

var SCHEMA_VERSION = '1';

var openSpreadsheets_ = {}; // per-execution memo

function spreadsheet_(id) {
  if (!openSpreadsheets_[id]) openSpreadsheets_[id] = SpreadsheetApp.openById(id);
  return openSpreadsheets_[id];
}

function sheet_(name) {
  var sh = spreadsheet_(requireProp_('DATA_SHEET_ID')).getSheetByName(name);
  if (!sh) throw apiError_('NOT_CONFIGURED', 'The ' + name + ' tab is missing. Run setup again.');
  return sh;
}

function toRow_(cols, obj) {
  return cols.map(function (c) {
    var v = obj[c];
    return v === null || v === undefined ? '' : String(v);
  });
}

/** Every row of a table as an object of strings, plus _row (its sheet row number). */
function readTable_(name) {
  var cols = TABLES[name];
  var sh = sheet_(name);
  var last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, cols.length).getValues().map(function (r, i) {
    var o = { _row: i + 2 };
    cols.forEach(function (c, j) { o[c] = r[j] === null || r[j] === undefined ? '' : String(r[j]); });
    return o;
  });
}

/** Append rows with the Sheets API, which is atomic even while other executions append too. */
function appendRows_(spreadsheetId, sheetName, cols, objs) {
  if (!objs.length) return;
  Sheets.Spreadsheets.Values.append(
    { values: objs.map(function (o) { return toRow_(cols, o); }) },
    spreadsheetId,
    sheetName + '!A1',
    { valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS' }
  );
}

function insertRows_(name, objs) {
  appendRows_(requireProp_('DATA_SHEET_ID'), name, TABLES[name], objs);
}

/** Overwrite one row read by readTable_. Hold the script lock if rows in this table can be deleted. */
function updateRow_(name, obj) {
  var cols = TABLES[name];
  sheet_(name).getRange(obj._row, 1, 1, cols.length).setNumberFormat('@').setValues([toRow_(cols, obj)]);
}

/** Delete every row whose `column` equals `value`. Call under the script lock. */
function deleteWhere_(name, column, value) {
  var rows = readTable_(name).filter(function (o) { return o[column] === value; }).map(function (o) { return o._row; });
  var sh = sheet_(name);
  // Bottom-up, one call per contiguous run, so earlier row numbers stay valid.
  var i = rows.length - 1;
  while (i >= 0) {
    var end = rows[i];
    var start = end;
    while (i > 0 && rows[i - 1] === start - 1) { start--; i--; }
    sh.deleteRows(start, end - start + 1);
    i--;
  }
  return rows.length;
}

/* ============ Config ============ */

function getConfig_(key) {
  var hit = readTable_('Config').filter(function (r) { return r.key === key; })[0];
  return hit ? hit.value : '';
}

/** Call under the script lock. */
function setConfig_(key, value) {
  var hit = readTable_('Config').filter(function (r) { return r.key === key; })[0];
  if (hit) {
    hit.value = value;
    updateRow_('Config', hit);
  } else {
    insertRows_('Config', [{ key: key, value: value }]);
  }
}

/* ============ Responses (one spreadsheet per school year) ============ */

function responsesSpreadsheetId_() {
  var key = 'responsesSheet:' + schoolYear_();
  var id = getConfig_(key);
  if (id) return id;
  return withLock_(function () {
    var again = getConfig_(key);
    if (again) return again;
    var ss = SpreadsheetApp.create('Hands Up Responses ' + schoolYear_());
    var sh = ss.getSheets()[0];
    sh.setName('Responses');
    formatTable_(sh, RESPONSES_COLUMNS);
    setConfig_(key, ss.getId());
    return ss.getId();
  });
}

function appendResponses_(rows) {
  if (rows.length) appendRows_(responsesSpreadsheetId_(), 'Responses', RESPONSES_COLUMNS, rows);
}

/** Header row in house style, all columns plain text. */
function formatTable_(sh, cols) {
  sh.getRange(1, 1, sh.getMaxRows(), cols.length).setNumberFormat('@');
  sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold').setBackground('#63419A').setFontColor('#FFFFFF');
  sh.setFrozenRows(1);
}

/** Log an unexpected server error. Never throws. */
function logError_(action, code, message, actor) {
  try {
    insertRows_('Errors', [{ timestamp: nowIso_(), action: action || '', code: code || '', message: String(message).slice(0, 500), actor: actor || '' }]);
  } catch (e) { /* logging must not break the response */ }
}
