/**
 * Hands Up by Roy-Hart: Apps Script API (router).
 *
 * Deployed as a web app: Execute as Me (the district service account), access Anyone. Access
 * control is enforced in code, not by the deployment (handoff section 3): a cross-origin fetch from
 * GitHub Pages cannot carry Google login cookies. Requests are POSTs with a text/plain JSON body
 * (no CORS preflight); every response is JSON, never an HTML error page.
 *
 * Auth kinds:
 *   public   no credentials (ping, signIn, join; session calls check their own device/teacher token)
 *   teacher  a Hands Up teacher token from signIn (auth.gs)
 */

var API_VERSION = 2;
var MAX_BODY_CHARS = 250000;

// Built per request, not at load time: Apps Script loads each file separately, so functions from
// files after this one don't exist yet when this file's top-level code runs.
function routes_() {
  return {
    ping: { auth: 'public', fn: ping_ },
    signIn: { auth: 'public', fn: signIn_ },
    join: { auth: 'public', fn: join_ },
    poll: { auth: 'public', fn: poll_ },
    command: { auth: 'public', fn: command_ },
    observe: { auth: 'public', fn: observe_ },

    me: { auth: 'teacher', fn: function (t) { return { ok: true, email: t.email, name: t.name, role: t.role }; } },
    signOut: { auth: 'teacher', fn: signOut_ },
    rosterSections: { auth: 'teacher', fn: rosterSections_ },
    listClasses: { auth: 'teacher', fn: listClasses_ },
    getClass: { auth: 'teacher', fn: getClass_ },
    createClassFromRoster: { auth: 'teacher', fn: createClassFromRoster_ },
    createClass: { auth: 'teacher', fn: createClass_ },
    updateClass: { auth: 'teacher', fn: updateClass_ },
    refreshClassFromRoster: { auth: 'teacher', fn: refreshClassFromRoster_ },
    archiveClass: { auth: 'teacher', fn: archiveClass_ },
    listSets: { auth: 'teacher', fn: listSets_ },
    getSet: { auth: 'teacher', fn: getSet_ },
    saveSet: { auth: 'teacher', fn: saveSet_ },
    duplicateSet: { auth: 'teacher', fn: duplicateSet_ },
    deleteSet: { auth: 'teacher', fn: deleteSet_ },
    startSession: { auth: 'teacher', fn: startSession_ },
    listSessions: { auth: 'teacher', fn: listSessions_ },
    importInfo: { auth: 'teacher', fn: importInfo_ },
    importPreview: { auth: 'teacher', fn: importPreview_ },
    getSessionReport: { auth: 'teacher', fn: getSessionReport_ },
    getSessionResponses: { auth: 'teacher', fn: getSessionResponses_ },
    classReport: { auth: 'teacher', fn: classReport_ },
    adminOverview: { auth: 'teacher', fn: adminOverview_ },
    adminRosterCheck: { auth: 'teacher', fn: adminRosterCheck_ },
    retentionStatus: { auth: 'teacher', fn: retentionStatus_ },
    retentionPurge: { auth: 'teacher', fn: retentionPurge_ },

    // Phase 0 diagnostics (spike/roundtrip.html)
    spikeObserve: { auth: 'public', fn: spikeObserve_ },
    spikePoll: { auth: 'public', fn: spikePoll_ },
  };
}

function doPost(e) {
  var started = Date.now();
  var msg = {};
  var actor = '';
  var res;
  try {
    var body = (e && e.postData && e.postData.contents) || '';
    if (body.length > MAX_BODY_CHARS) throw apiError_('TOO_LARGE', 'Request is too large.');
    msg = JSON.parse(body || '{}');
    if (msg.apiVersion !== API_VERSION) throw apiError_('VERSION_MISMATCH', 'Hands Up was updated. Please refresh the page.');
    var routes = routes_();
    var route = Object.prototype.hasOwnProperty.call(routes, msg.action) ? routes[msg.action] : null;
    if (!route) throw apiError_('UNKNOWN_ACTION', 'Unknown action.');
    if (route.auth === 'teacher') {
      var teacher = requireTeacher_(msg);
      actor = teacher.email;
      res = route.fn(teacher, msg);
    } else {
      res = route.fn(msg);
    }
  } catch (err) {
    var code = (err && err.code) || 'SERVER_ERROR';
    res = { ok: false, code: code, message: code === 'SERVER_ERROR' ? 'Something went wrong on the server: ' + String((err && err.message) || err) : err.message };
    if (code === 'SERVER_ERROR') logError_(msg.action, code, err && err.stack ? err.stack : err, actor);
  }
  res.apiVersion = API_VERSION;
  res.requestId = msg.requestId || null;
  res.serverMs = Date.now() - started;
  return json_(res);
}

function doGet(e) {
  var page = (e && e.parameter && e.parameter.page) || 'camera';
  if (page === 'ping') return json_({ ok: true, apiVersion: API_VERSION, serverTime: nowIso_() });
  var t = HtmlService.createTemplateFromFile('CameraTest');
  t.pagesBase = prop_('PAGES_BASE', 'https://csgitspace.github.io/hands-up');
  return t.evaluate()
    .setTitle('Hands Up · Camera test (Path A)')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function ping_(msg) {
  return { ok: true, serverTime: nowIso_(), echoChars: JSON.stringify(msg.payload || '').length };
}
