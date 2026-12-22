/**
 * Hands Up: shared helpers.
 */

function apiError_(code, message) {
  var err = new Error(message);
  err.code = code;
  return err;
}

function prop_(k, d) {
  var v = PropertiesService.getScriptProperties().getProperty(k);
  v = v ? String(v).trim() : v;
  return v ? v : d;
}

function requireProp_(k) {
  var v = prop_(k);
  if (!v) throw apiError_('NOT_CONFIGURED', 'Hands Up is not fully set up yet (missing ' + k + '). Ask the technology office.');
  return v;
}

/** Comma/space/semicolon-separated Script Property as a lower-cased list. */
function listProp_(k) {
  return String(prop_(k, '')).toLowerCase().split(/[\s,;]+/).filter(String);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function newId_(prefix) {
  return prefix + Utilities.getUuid().replace(/-/g, '').slice(0, 14);
}

/** 244 random bits, for bearer tokens. */
function newToken_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}

function digest_(s) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s));
}

function nowIso_() {
  return new Date().toISOString();
}

/** "2026-27" for any date from July 2026 through June 2027. */
function schoolYear_(d) {
  d = d || new Date();
  var start = d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1;
  return start + '-' + String(start + 1).slice(2);
}

/** Run fn holding the script lock. Keep the work inside short: every live session shares this lock. */
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (e) {
    throw apiError_('BUSY', 'The server is busy. Please try again.');
  }
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function str_(v) {
  return v === null || v === undefined ? '' : String(v).trim();
}

function clip_(v, n) {
  return str_(v).slice(0, n);
}
