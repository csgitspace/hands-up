/**
 * Hands Up: one-time setup. Safe to run again.
 *
 * Run setup() from the Apps Script editor while signed in as the script owner. The first run asks
 * for permission (Sheets, and outside requests to verify Google sign-in). It then creates the
 * "Hands Up Data" spreadsheet if there isn't one, makes sure every tab and header exists, and
 * checks the other settings.
 *
 * Script Properties (Project Settings -> Script properties):
 *   OAUTH_CLIENT_ID    Google sign-in client ID (Google Cloud -> Google Auth Platform -> Clients)
 *   ROSTER_SHEET_ID    Roster Sync master Sheet
 *   ADMIN_EMAILS       comma-separated
 *   ALLOWED_DOMAIN     default royhart.org
 *   TEACHER_ALLOWLIST  optional: staff who are not on the Roster Sync Staff tab
 *   DATA_SHEET_ID      set by setup()
 */

function setup() {
  var props = PropertiesService.getScriptProperties();
  var report = [];
  if (!props.getProperty('ALLOWED_DOMAIN')) props.setProperty('ALLOWED_DOMAIN', 'royhart.org');

  var id = props.getProperty('DATA_SHEET_ID');
  var ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.create('Hands Up Data');
  if (!id) {
    props.setProperty('DATA_SHEET_ID', ss.getId());
    report.push('Created the Hands Up Data spreadsheet: ' + ss.getUrl());
  }
  var placeholder = ss.getSheets().length === 1 && ss.getSheets()[0].getLastRow() === 0 && !TABLES[ss.getSheets()[0].getName()] ? ss.getSheets()[0] : null;

  Object.keys(TABLES).forEach(function (name) {
    var cols = TABLES[name];
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    if (sh.getLastRow() === 0) {
      formatTable_(sh, cols);
      report.push('Added tab ' + name);
    } else {
      var header = sh.getRange(1, 1, 1, cols.length).getValues()[0].map(String);
      if (header.join('|') !== cols.join('|')) throw new Error('The ' + name + ' tab has unexpected headers: ' + header.join(', ') + '. Expected: ' + cols.join(', '));
    }
  });
  if (placeholder) ss.deleteSheet(placeholder);

  withLock_(function () { setConfig_('schemaVersion', SCHEMA_VERSION); });

  if (!props.getProperty('OAUTH_CLIENT_ID')) report.push('WARNING: OAUTH_CLIENT_ID is not set yet. Teachers cannot sign in until it is.');
  if (!props.getProperty('ADMIN_EMAILS')) report.push('WARNING: ADMIN_EMAILS is not set.');
  if (props.getProperty('ROSTER_SHEET_ID')) {
    try {
      report.push('Roster: ' + Object.keys(staffEmails_()).length + ' staff emails found on the Staff tab.');
      rosterTab_('Roster', ROSTER_COLUMNS);
      report.push('Roster: the Roster tab has every column Hands Up needs.');
    } catch (e) {
      report.push('WARNING: roster check failed: ' + e.message);
    }
  } else {
    report.push('WARNING: ROSTER_SHEET_ID is not set. Classes can only be created by pasting names.');
  }
  report.push('Setup finished. Data spreadsheet: ' + ss.getUrl());
  Logger.log(report.join('\n'));
  return report;
}
