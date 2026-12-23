/**
 * Hands Up: classes and card assignments.
 *
 * A class belongs to one teacher. Each active student has a card number 1-40, unique within the
 * class. Card numbers never move on their own: a roster refresh only adds students (at the lowest
 * free numbers) and deactivates students who left. Rows in ClassStudents are never deleted, so row
 * numbers are stable and updates need no lock.
 */

var MAX_CARDS = 40;

function listClasses_(teacher) {
  var counts = {};
  readTable_('ClassStudents').forEach(function (s) {
    if (s.active === 'true') counts[s.classId] = (counts[s.classId] || 0) + 1;
  });
  return {
    ok: true,
    classes: readTable_('Classes')
      .filter(function (c) { return c.teacherEmail === teacher.email && c.archived !== 'true'; })
      .map(function (c) {
        return { classId: c.classId, name: c.name, period: c.period, source: c.source, schoolYear: c.schoolYear, students: counts[c.classId] || 0 };
      })
      .sort(function (a, b) { return a.period.localeCompare(b.period, undefined, { numeric: true }) || a.name.localeCompare(b.name); }),
  };
}

function ownedClass_(teacher, classId) {
  var c = readTable_('Classes').filter(function (r) { return r.classId === classId; })[0];
  if (!c || c.teacherEmail !== teacher.email) throw apiError_('NOT_FOUND', 'That class was not found.');
  return c;
}

function studentRows_(classId) {
  return readTable_('ClassStudents').filter(function (s) { return s.classId === classId; });
}

function publicStudent_(s) {
  return { studentKey: s.studentKey, displayName: s.displayName, lastInitial: s.lastInitial, cardNumber: Number(s.cardNumber) || null, active: s.active === 'true' };
}

function getClass_(teacher, msg) {
  var c = ownedClass_(teacher, msg.classId);
  var students = studentRows_(c.classId).map(publicStudent_).sort(function (a, b) {
    return (b.active - a.active) || ((a.cardNumber || 99) - (b.cardNumber || 99));
  });
  return { ok: true, class: { classId: c.classId, name: c.name, period: c.period, source: c.source, sectionKey: c.sectionKey, schoolYear: c.schoolYear }, students: students };
}

/**
 * Display names: first name plus enough of the last name to tell students apart
 * ("Emma S.", or "Emma Sm." / "Emma St." if two Emma S. share a class).
 */
function displayNames_(people) {
  var out = people.map(function (p) { return { first: p.first, last: p.last, n: 1 }; });
  for (var pass = 0; pass < 4; pass++) {
    var seen = {};
    out.forEach(function (p) {
      var k = (p.first + ' ' + p.last.slice(0, p.n)).toLowerCase();
      seen[k] = (seen[k] || 0) + 1;
    });
    var again = false;
    out.forEach(function (p) {
      if (seen[(p.first + ' ' + p.last.slice(0, p.n)).toLowerCase()] > 1 && p.n < p.last.length) { p.n++; again = true; }
    });
    if (!again) break;
  }
  return out.map(function (p) {
    var initial = p.last.slice(0, p.n);
    return { displayName: p.first || p.last, lastInitial: initial ? initial.charAt(0).toUpperCase() + initial.slice(1) : '' };
  });
}

function rosterSections_(teacher) {
  var existing = {};
  readTable_('Classes').forEach(function (c) {
    if (c.teacherEmail === teacher.email && c.archived !== 'true' && c.sectionKey) existing[c.sectionKey] = c.classId;
  });
  return {
    ok: true,
    lastSync: lastRosterSync_(),
    sections: teacherSections_(teacher.email).map(function (s) {
      s.classId = existing[s.sectionKey] || null; // already added
      return s;
    }),
  };
}

function createClassFromRoster_(teacher, msg) {
  var sectionKey = str_(msg.sectionKey);
  var already = readTable_('Classes').filter(function (c) {
    return c.teacherEmail === teacher.email && c.sectionKey === sectionKey && c.archived !== 'true';
  })[0];
  if (already) return { ok: true, classId: already.classId, existed: true };

  var sec = sectionStudents_(teacher.email, sectionKey);
  if (!sec.students.length) throw apiError_('BAD_REQUEST', 'That section has no students.');
  if (sec.students.length > MAX_CARDS) throw apiError_('TOO_MANY', 'That section has ' + sec.students.length + ' students, but card sets go up to ' + MAX_CARDS + '.');
  var classId = newId_('C');
  var names = displayNames_(sec.students);
  insertRows_('Classes', [{
    classId: classId, teacherEmail: teacher.email, name: sec.section.title, period: sec.section.period, schoolYear: schoolYear_(),
    source: 'roster', sectionKey: sectionKey, archived: 'false', createdAt: nowIso_(),
  }]);
  insertRows_('ClassStudents', sec.students.map(function (s, i) {
    return { classId: classId, studentKey: s.studentKey, displayName: names[i].displayName, lastInitial: names[i].lastInitial, cardNumber: i + 1, active: 'true' };
  }));
  return { ok: true, classId: classId };
}

/** msg.students: [{first, last}] in the order to number them (a pasted list keeps its order). */
function createClass_(teacher, msg) {
  var name = clip_(msg.name, 80);
  if (!name) throw apiError_('BAD_REQUEST', 'Give the class a name.');
  var people = (Array.isArray(msg.students) ? msg.students : [])
    .map(function (s) { return { first: clip_(s.first, 40), last: clip_(s.last, 40) }; })
    .filter(function (s) { return s.first || s.last; });
  if (people.length > MAX_CARDS) throw apiError_('TOO_MANY', 'Card sets go up to ' + MAX_CARDS + ' students.');
  var classId = newId_('C');
  var names = displayNames_(people);
  insertRows_('Classes', [{
    classId: classId, teacherEmail: teacher.email, name: name, period: clip_(msg.period, 20), schoolYear: schoolYear_(),
    source: 'manual', sectionKey: '', archived: 'false', createdAt: nowIso_(),
  }]);
  insertRows_('ClassStudents', people.map(function (p, i) {
    return { classId: classId, studentKey: newId_('m'), displayName: names[i].displayName, lastInitial: names[i].lastInitial, cardNumber: i + 1, active: 'true' };
  }));
  return { ok: true, classId: classId };
}

/**
 * Save the class name/period and its students. msg.students lists every student: existing ones by
 * studentKey (rename, renumber, activate/deactivate), new ones without a key.
 */
function updateClass_(teacher, msg) {
  var c = ownedClass_(teacher, msg.classId);
  var rows = studentRows_(c.classId);
  var byKey = {};
  rows.forEach(function (r) { byKey[r.studentKey] = r; });
  var incoming = Array.isArray(msg.students) ? msg.students : [];

  var used = {};
  incoming.forEach(function (s) {
    if (s.active === false) return;
    var n = Number(s.cardNumber);
    if (!(n >= 1 && n <= MAX_CARDS && Math.floor(n) === n)) throw apiError_('BAD_REQUEST', 'Card numbers must be 1 to ' + MAX_CARDS + '.');
    if (used[n]) throw apiError_('BAD_REQUEST', 'Card ' + n + ' is assigned twice.');
    used[n] = true;
  });

  var added = [];
  incoming.forEach(function (s) {
    var fields = {
      displayName: clip_(s.displayName, 40), lastInitial: clip_(s.lastInitial, 12),
      cardNumber: s.active === false ? str_(s.cardNumber) : String(Number(s.cardNumber)), active: s.active === false ? 'false' : 'true',
    };
    if (!fields.displayName) throw apiError_('BAD_REQUEST', 'Every student needs a name.');
    var row = s.studentKey && byKey[s.studentKey];
    if (row) {
      if (row.displayName !== fields.displayName || row.lastInitial !== fields.lastInitial || row.cardNumber !== fields.cardNumber || row.active !== fields.active) {
        Object.keys(fields).forEach(function (k) { row[k] = fields[k]; });
        updateRow_('ClassStudents', row);
      }
    } else if (!s.studentKey) {
      fields.classId = c.classId;
      fields.studentKey = newId_('m');
      added.push(fields);
    }
  });
  insertRows_('ClassStudents', added);

  var name = clip_(msg.name, 80) || c.name;
  var period = msg.period === undefined ? c.period : clip_(msg.period, 20);
  if (name !== c.name || period !== c.period) {
    c.name = name;
    c.period = period;
    updateRow_('Classes', c);
  }
  return getClass_(teacher, { classId: c.classId });
}

/** Add new roster students at the lowest free card numbers and deactivate students who left. Never renumbers. */
function refreshClassFromRoster_(teacher, msg) {
  var c = ownedClass_(teacher, msg.classId);
  if (c.source !== 'roster') throw apiError_('BAD_REQUEST', 'This class was not created from the roster.');
  var sec = sectionStudents_(teacher.email, c.sectionKey);
  var rows = studentRows_(c.classId);
  var inRoster = {};
  sec.students.forEach(function (s) { inRoster[s.studentKey] = s; });
  var inClass = {};
  rows.forEach(function (r) { inClass[r.studentKey] = r; });

  // Deactivate leavers first, so a newcomer can take a card a leaver just freed.
  var removed = 0;
  rows.forEach(function (r) {
    if (r.active === 'true' && r.studentKey.charAt(0) !== 'm' && !inRoster[r.studentKey]) {
      r.active = 'false';
      updateRow_('ClassStudents', r);
      removed++;
    }
  });
  var used = {};
  rows.forEach(function (r) { if (r.active === 'true') used[Number(r.cardNumber)] = true; });

  var newcomers = sec.students.filter(function (s) { return !inClass[s.studentKey]; });
  var names = displayNames_(newcomers);
  var added = [];
  var next = 1;
  newcomers.forEach(function (s, i) {
    while (used[next]) next++;
    if (next > MAX_CARDS) throw apiError_('TOO_MANY', 'No free card numbers left (cards go up to ' + MAX_CARDS + ').');
    used[next] = true;
    added.push({ classId: c.classId, studentKey: s.studentKey, displayName: names[i].displayName, lastInitial: names[i].lastInitial, cardNumber: next, active: 'true' });
  });
  insertRows_('ClassStudents', added);
  var out = getClass_(teacher, { classId: c.classId });
  out.added = added.length;
  out.removed = removed;
  return out;
}

function archiveClass_(teacher, msg) {
  var c = ownedClass_(teacher, msg.classId);
  c.archived = 'true';
  updateRow_('Classes', c);
  return { ok: true };
}
