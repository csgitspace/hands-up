// Runs the real apps-script/*.gs code in Node against in-memory stand-ins for the Apps Script
// services it uses (SpreadsheetApp, the Sheets API, CacheService, LockService, PropertiesService,
// UrlFetchApp, Utilities, ContentService). Used by the server tests and tools/dev-server.mjs.
//
// Like Apps Script, each .gs file is evaluated as its own script, in file-name order, in one shared
// global scope, so top-level code that depends on a later file fails here too.

import vm from 'node:vm';
import fs from 'node:fs';
import crypto from 'node:crypto';

const GAS_DIR = new URL('../../apps-script/', import.meta.url);
const CACHE_MAX_VALUE = 100 * 1024;
const CACHE_MAX_TTL = 21600;

class Range {
  constructor(sheet, row, col, numRows, numCols) {
    if (row < 1 || col < 1 || numRows < 1 || numCols < 1) throw new Error(`Invalid range ${row},${col},${numRows},${numCols}`);
    Object.assign(this, { sheet, row, col, numRows, numCols });
  }
  getValues() {
    const out = [];
    for (let r = 0; r < this.numRows; r++) {
      const src = this.sheet.data[this.row - 1 + r] || [];
      const line = [];
      for (let c = 0; c < this.numCols; c++) line.push(src[this.col - 1 + c] ?? '');
      out.push(line);
    }
    return out;
  }
  setValues(values) {
    if (values.length !== this.numRows || values.some((r) => r.length !== this.numCols)) {
      throw new Error(`setValues: data is ${values.length}x${values[0] && values[0].length}, range is ${this.numRows}x${this.numCols}`);
    }
    values.forEach((line, r) => {
      const i = this.row - 1 + r;
      while (this.sheet.data.length <= i) this.sheet.data.push([]);
      line.forEach((v, c) => { this.sheet.data[i][this.col - 1 + c] = v === undefined || v === null ? '' : v; });
    });
    return this;
  }
  getRow() { return this.row; }
  createTextFinder(text) {
    let entire = false;
    const range = this;
    return {
      matchEntireCell(v) { entire = v; return this; },
      findAll() {
        const hits = [];
        range.getValues().forEach((line, r) => line.forEach((v, c) => {
          const cell = String(v);
          if (entire ? cell === text : cell.includes(text)) hits.push(new Range(range.sheet, range.row + r, range.col + c, 1, 1));
        }));
        return hits;
      },
    };
  }
  setNumberFormat() { return this; }
  setFontWeight() { return this; }
  setBackground() { return this; }
  setFontColor() { return this; }
}

let sheetIdSeq = 0;
class Sheet {
  constructor(spreadsheet, name) { this.spreadsheet = spreadsheet; this.name = name; this.data = []; this.id = sheetIdSeq++; }
  getSheetId() { return this.id; }
  getName() { return this.name; }
  setName(n) { this.name = n; return this; }
  getLastRow() {
    for (let i = this.data.length - 1; i >= 0; i--) if ((this.data[i] || []).some((v) => v !== '')) return i + 1;
    return 0;
  }
  getLastColumn() { return Math.max(0, ...this.data.map((r) => r.length)); }
  getMaxRows() { return Math.max(1000, this.data.length); }
  getRange(row, col, numRows = 1, numCols = 1) { return new Range(this, row, col, numRows, numCols); }
  getDataRange() { return this.getRange(1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  deleteRows(start, n) {
    if (start < 1 || start + n - 1 > this.data.length) throw new Error(`deleteRows out of range: ${start}+${n} of ${this.data.length}`);
    this.data.splice(start - 1, n);
  }
  appendRow(values) { this.data.splice(this.getLastRow(), 0, values.slice()); return this; }
  setFrozenRows() { return this; }
}

class Spreadsheet {
  constructor(id, name) { this.id = id; this.name = name; this.sheets = [new Sheet(this, 'Sheet1')]; this.owner = 'service-account@example.org'; this.editors = []; this.viewers = []; }
  getOwner() { return { getEmail: () => this.owner }; }
  getEditors() { return this.editors.map((e) => ({ getEmail: () => e })); }
  getViewers() { return this.viewers.map((e) => ({ getEmail: () => e })); }
  getId() { return this.id; }
  getName() { return this.name; }
  getUrl() { return `https://docs.google.com/spreadsheets/d/${this.id}/edit`; }
  getSheets() { return this.sheets.slice(); }
  getSheetByName(n) { return this.sheets.find((s) => s.name === n) || null; }
  insertSheet(n) {
    if (this.getSheetByName(n)) throw new Error(`A sheet named ${n} already exists`);
    const s = new Sheet(this, n);
    this.sheets.push(s);
    return s;
  }
  deleteSheet(sheet) { this.sheets = this.sheets.filter((s) => s !== sheet); }
}

/**
 * @param {object} [opts]
 * @param {object} [opts.properties] initial Script Properties
 * @param {(url: string, options: object, props: object) => {code: number, body: string}} [opts.fetch] UrlFetchApp handler
 */
export function createGas({ properties = {}, fetch } = {}) {
  const spreadsheets = new Map();
  const props = { ...properties };
  const cache = new Map();
  const log = [];
  const forms = new Map(); // id -> {title, editors: [email], items: [{type, title, choices: [{value, correct}]}]}
  let idSeq = 0;

  const createSpreadsheet = (name) => {
    const id = `mock${++idSeq}-${crypto.randomBytes(16).toString("hex")}`; // Google IDs are long; the importer checks
    const ss = new Spreadsheet(id, name);
    spreadsheets.set(id, ss);
    return ss;
  };

  const globals = {
    console,
    SpreadsheetApp: {
      openById(id) {
        const ss = spreadsheets.get(id);
        if (!ss) throw new Error(`No spreadsheet with id ${id}`);
        return ss;
      },
      create: createSpreadsheet,
    },
    Sheets: {
      Spreadsheets: {
        Values: {
          append(body, spreadsheetId, range, options) {
            if (!options || options.valueInputOption !== 'RAW') throw new Error('append: expected RAW input');
            const ss = globals.SpreadsheetApp.openById(spreadsheetId);
            const sheet = ss.getSheetByName(range.split('!')[0]);
            if (!sheet) throw new Error(`append: no sheet in ${range}`);
            const at = sheet.getLastRow();
            sheet.data.splice(at, 0, ...body.values.map((r) => r.map((v) => (typeof v === 'string' ? v : String(v)))));
            return { updates: { updatedRows: body.values.length } };
          },
        },
      },
    },
    CacheService: {
      getScriptCache: () => ({
        get(k) {
          const e = cache.get(k);
          if (!e || e.exp < Date.now()) return null;
          return e.v;
        },
        put(k, v, ttl = 600) {
          if (String(k).length > 250) throw new Error('Cache key too long');
          if (String(v).length > CACHE_MAX_VALUE) throw new Error(`Cache value too large: ${String(v).length} chars`);
          cache.set(k, { v: String(v), exp: Date.now() + Math.min(ttl, CACHE_MAX_TTL) * 1000 });
        },
        remove(k) { cache.delete(k); },
      }),
    },
    FormApp: {
      ItemType: { MULTIPLE_CHOICE: 'MULTIPLE_CHOICE', LIST: 'LIST', CHECKBOX: 'CHECKBOX', TEXT: 'TEXT', PARAGRAPH_TEXT: 'PARAGRAPH_TEXT', SECTION_HEADER: 'SECTION_HEADER', PAGE_BREAK: 'PAGE_BREAK', IMAGE: 'IMAGE', VIDEO: 'VIDEO' },
      openById(id) {
        const f = forms.get(id);
        if (!f) throw new Error(`No form with id ${id} (or no access)`);
        const choiceItem = (it) => ({ getChoices: () => it.choices.map((c) => ({ getValue: () => c.value, isCorrectAnswer: () => !!c.correct })) });
        return {
          getTitle: () => f.title,
          getEditors: () => f.editors.map((e) => ({ getEmail: () => e })),
          getItems: () => f.items.map((it) => ({ getType: () => it.type, getTitle: () => it.title, asMultipleChoiceItem: () => choiceItem(it), asListItem: () => choiceItem(it) })),
        };
      },
    },
    LockService: {
      getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {}, hasLock: () => true }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (k in props ? props[k] : null),
        setProperty(k, v) { props[k] = String(v); return this; },
        setProperties(values) { for (const [k, v] of Object.entries(values)) props[k] = String(v); return this; },
        deleteProperty(k) { delete props[k]; return this; },
        getProperties: () => ({ ...props }),
      }),
    },
    UrlFetchApp: {
      fetch(url, options) {
        if (!fetch) throw new Error(`UrlFetchApp.fetch not mocked: ${url}`);
        const r = fetch(url, options || {}, props);
        return { getResponseCode: () => r.code, getContentText: () => r.body };
      },
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      getUuid: () => crypto.randomUUID(),
      computeDigest: (alg, s) => Array.from(crypto.createHash('sha256').update(String(s), 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b)),
      base64EncodeWebSafe: (bytes) => Buffer.from(bytes.map((b) => b & 255)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      sleep() {},
      parseCsv: parseCsv,
    },
    ContentService: {
      MimeType: { JSON: 'JSON' },
      createTextOutput: (content) => ({ setMimeType() { return this; }, getContent: () => content }),
    },
    HtmlService: {
      createTemplateFromFile: () => ({
        evaluate: () => ({ setTitle() { return this; }, addMetaTag() { return this; }, getContent: () => '' }),
      }),
    },
    Logger: { log: (m) => log.push(String(m)) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'service-account@example.org' }) },
  };

  const ctx = vm.createContext(globals);
  for (const file of fs.readdirSync(GAS_DIR).filter((f) => f.endsWith('.gs')).sort()) {
    vm.runInContext(fs.readFileSync(new URL(file, GAS_DIR), 'utf8'), ctx, { filename: `apps-script/${file}` });
  }

  /** POST a message the way the Pages client does and return the parsed JSON response. */
  const call = (action, params = {}) => {
    const body = JSON.stringify({ apiVersion: ctx.API_VERSION, requestId: 't', ...params, action });
    return JSON.parse(ctx.doPost({ postData: { contents: body } }).getContent());
  };

  return { ctx, call, props, cache, spreadsheets, createSpreadsheet, forms, log };
}

/** RFC 4180 CSV, like Utilities.parseCsv. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/** A Google tokeninfo stand-in: "test:<email>" tokens verify; "expired:<email>" ones are expired. */
export function tokeninfoMock({ name } = {}) {
  return (url, options, gasProps) => {
    const m = /tokeninfo\?id_token=([^&]+)/.exec(url);
    if (!m) return { code: 404, body: '{}' };
    const token = decodeURIComponent(m[1]);
    const [kind, email = '', aud] = token.split(':');
    if (kind !== 'test' && kind !== 'expired') return { code: 400, body: '{"error":"invalid_token"}' };
    const domain = email.split('@')[1] || '';
    return {
      code: 200,
      body: JSON.stringify({
        aud: aud || gasProps.OAUTH_CLIENT_ID, email, email_verified: 'true', hd: domain,
        exp: String(Math.floor(Date.now() / 1000) + (kind === 'expired' ? -60 : 3600)),
        name: name || email.split('@')[0],
      }),
    };
  };
}
