/**
 * Hands Up: authentication.
 *
 * Teachers sign in on the Pages site with Google Identity Services. signIn verifies the Google ID
 * token once (Google's tokeninfo endpoint: audience, expiry, verified email, royhart.org domain),
 * checks the teacher is on the Roster Sync Staff tab, an allow-list, or the admin list, and returns
 * a Hands Up teacher token (random, held in CacheService for 6 hours). Every other teacher request
 * carries that token, so no request waits on Google and a class period never outlives sign-in.
 *
 * Scanners and panel views use session-scoped device tokens instead (see session.gs).
 *
 * Script Properties: OAUTH_CLIENT_ID (required), ALLOWED_DOMAIN (default royhart.org),
 * ADMIN_EMAILS, TEACHER_ALLOWLIST (comma-separated; for staff not on the Staff tab).
 */

var TEACHER_TOKEN_TTL_S = 21600; // CacheService maximum

function verifyIdToken_(idToken) {
  if (!idToken) throw apiError_('AUTH_REQUIRED', 'Please sign in.');
  var cache = CacheService.getScriptCache();
  var key = 'idt:' + digest_(idToken);
  var hit = cache.get(key);
  if (hit) return JSON.parse(hit);

  var res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw apiError_('AUTH_INVALID', 'Google sign-in could not be verified. Please sign in again.');
  var t = JSON.parse(res.getContentText());
  var domain = prop_('ALLOWED_DOMAIN', 'royhart.org').toLowerCase();
  var email = str_(t.email).toLowerCase();
  var expS = Number(t.exp);
  if (t.aud !== requireProp_('OAUTH_CLIENT_ID')) throw apiError_('AUTH_INVALID', 'This sign-in was not issued for Hands Up.');
  if (!(expS * 1000 > Date.now())) throw apiError_('AUTH_EXPIRED', 'Your Google sign-in expired. Please sign in again.');
  if (String(t.email_verified) !== 'true') throw apiError_('AUTH_INVALID', 'This Google account has no verified email.');
  if (str_(t.hd).toLowerCase() !== domain && email.slice(-(domain.length + 1)) !== '@' + domain) {
    throw apiError_('WRONG_DOMAIN', 'Please sign in with your ' + domain + ' account.');
  }
  var identity = { email: email, name: str_(t.name) || email };
  cache.put(key, JSON.stringify(identity), Math.max(1, Math.min(300, Math.floor(expS - Date.now() / 1000))));
  return identity;
}

/** 'admin' or 'teacher', or throws NOT_STAFF. Students may share the domain, so the domain alone is not enough. */
function teacherRole_(email) {
  if (listProp_('ADMIN_EMAILS').indexOf(email) >= 0) return 'admin';
  if (listProp_('TEACHER_ALLOWLIST').indexOf(email) >= 0) return 'teacher';
  if (staffEmails_()[email]) return 'teacher';
  throw apiError_('NOT_STAFF', 'Hands Up is for Roy-Hart staff. If you are staff, ask the technology office to add you.');
}

function signIn_(msg) {
  var id = verifyIdToken_(msg.idToken);
  var role = teacherRole_(id.email);
  touchTeacher_(id.email, id.name, role);
  var token = newToken_();
  var record = { email: id.email, name: id.name, role: role };
  CacheService.getScriptCache().put('tt:' + token, JSON.stringify(record), TEACHER_TOKEN_TTL_S);
  return { ok: true, teacherToken: token, email: id.email, name: id.name, role: role, expiresAt: Date.now() + TEACHER_TOKEN_TTL_S * 1000 };
}

function signOut_(teacher, msg) {
  CacheService.getScriptCache().remove('tt:' + msg.teacherToken);
  return { ok: true };
}

/** The signed-in teacher for this request, or throws AUTH_EXPIRED. */
function requireTeacher_(msg) {
  var rec = msg.teacherToken && CacheService.getScriptCache().get('tt:' + msg.teacherToken);
  if (!rec) throw apiError_('AUTH_EXPIRED', 'Please sign in again.');
  return JSON.parse(rec);
}

function touchTeacher_(email, name, role) {
  var row = readTable_('Teachers').filter(function (t) { return t.email === email; })[0];
  if (row) {
    row.name = name;
    row.lastLogin = nowIso_();
    row.role = role;
    updateRow_('Teachers', row);
  } else {
    insertRows_('Teachers', [{ email: email, name: name, createdAt: nowIso_(), lastLogin: nowIso_(), role: role }]);
  }
}
