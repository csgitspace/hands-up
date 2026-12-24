// Help: one dialog with a topic for each screen, opened by the Help buttons and the ? key.
// The text is static and written here, so it is set with innerHTML.

const TOPICS = {
  home: {
    title: 'Getting started',
    body: `
      <ol class="help-steps">
        <li><strong>Add your classes.</strong> <em>Add from my roster</em> brings in your eSchool sections; <em>Paste a class list</em> works for anything else. Students get card numbers 1, 2, 3… alphabetically.</li>
        <li><strong>Make a question set.</strong> Type questions, or use <em>Import questions</em> to paste them or bring them in from a Google Form, a Google Sheet or a CSV file.</li>
        <li><strong>Print cards</strong> once (Large size, laminated with <strong>matte</strong> film). One set of cards 1–40 works for all your classes; each student keeps the same number in your class.</li>
        <li><strong>Start a session.</strong> Pick the class and the questions. The control screen opens on your laptop; connect the iPad and the classroom display from there.</li>
      </ol>
      <p><strong>Use your phone as the scanner:</strong> point your phone's camera at the code in the <em>Scanner</em> box on the right of the home screen, or click <strong>Phone scanner</strong> at the top of any page. Then add it to your Home Screen.</p>
      <p class="help-tip">After each session, its <strong>Report</strong> appears under Recent sessions and on the class page.</p>`,
  },
  class: {
    title: 'Your class',
    body: `
      <h3>Card numbers</h3>
      <p>Each student keeps the same card number all year. To change one, use <strong>Swap</strong> (then <em>Swap here</em> on the other student) or type a new number, then <strong>Save changes</strong>.</p>
      <h3>Students joining or leaving</h3>
      <p><strong>Update from roster</strong> adds new students at the lowest free numbers and marks students who left. Nobody else's number changes. You can also add a student by hand or untick <em>Active</em>.</p>
      <h3>Printing</h3>
      <p><strong>Print cards</strong> prints this class's card numbers. <strong>Reprint</strong> next to a student replaces a lost or damaged card. <strong>Print card list</strong> gives you a one-page list of numbers and names: keep it private, since it's the only thing linking a card to a student.</p>
      <h3>Progress</h3>
      <p>After a few sessions you'll see the class trend, the students with the lowest scores so far, and <strong>cards to check</strong>: cards read on fewer than 60% of questions lately. That usually means a damaged or glossy card, or a student who isn't holding it up.</p>`,
  },
  set: {
    title: 'Question sets',
    body: `
      <h3>Writing questions</h3>
      <p>Each question needs at least choices A and B (True/False uses A and B). Mark the right answer with the circle beside it. Leave it unmarked for an opinion poll: those aren't scored.</p>
      <h3>Importing</h3>
      <ul>
        <li><strong>Paste:</strong> a question, then its choices on their own lines, with * before the correct one:
          <pre>1. What is the powerhouse of the cell?
A) Nucleus
*B) Mitochondria
C) Ribosome</pre></li>
        <li><strong>CSV file:</strong> columns <em>Question, A, B, C, D, Correct</em>. Correct can be a letter, 1–4, or the right choice's text. Kahoot and Quizizz spreadsheet templates work as-is.</li>
        <li><strong>Google Sheet:</strong> share it with the Hands Up account as a <em>Viewer</em> (the import screen shows the address), then paste its link.</li>
        <li><strong>Google Form:</strong> share it as an <em>Editor</em>, turn on <em>Make this a quiz</em> with an answer key, then paste the link you see while editing it (it ends in /edit).</li>
      </ul>
      <p>Every import shows a preview first. Nothing is added until you save the set.</p>
      <h3>Sharing</h3>
      <p><strong>Share with the district</strong> lets other teachers copy your set. They can't change yours.</p>`,
  },
  report: {
    title: 'Reading a report',
    body: `
      <ul>
        <li><strong>Class score:</strong> right answers divided by all answers, on questions with an answer key.</li>
        <li><strong>Participation:</strong> the average share of students whose card was read on each question.</li>
        <li><strong>Correct by question</strong> and <strong>Most missed</strong> show where to reteach. The most common wrong answer often points to the misconception.</li>
        <li><strong>Students:</strong> each student's answer to each question. <span class="help-chip ok">B ✓</span> correct, <span class="help-chip bad">C ✗</span> incorrect, – no answer.</li>
        <li><strong>CSV downloads:</strong> one row per student (good for a gradebook), or every answer with its time.</li>
      </ul>`,
  },
  admin: {
    title: 'Admin overview',
    body: `
      <p>Counts across the district; no student names appear here.</p>
      <ul>
        <li><strong>Cards to check:</strong> cards read on fewer than 60% of questions over a class's last five sessions. A reprint usually fixes it.</li>
        <li><strong>Roster check:</strong> explains why a teacher does or doesn't see sections under <em>Add from my roster</em>.</li>
        <li><strong>End of year:</strong> removes student-level answers for a past school year, as district policy says. Each session's per-question results and the class trends are kept.</li>
      </ul>`,
  },
  control: {
    title: 'Running a session',
    body: `
      <h3>Each question</h3>
      <p>Press <kbd>Space</kbd> (or the green button) to walk through: <strong>Start</strong> the question → <strong>Close answers</strong> → <strong>Reveal answer</strong> → <strong>Next</strong>. <em>Reveal now</em> closes and reveals in one step. <em>Reopen</em> lets a few more students answer if you closed too early; answers already in are kept.</p>
      <p><strong>Quick question</strong> asks something out loud: students answer A–D and you can set the right answer when you reveal. <strong>All questions</strong> lets you jump to any question or ask one again.</p>
      <h3>Connecting</h3>
      <p>Point a phone or iPad camera at the QR on this screen: it opens the scanner and joins. In the scanner app you can also tap <em>Scan the code</em>, or type the code. For the board, click <strong>Open panel view</strong> and move that window to the panel, or open present.html on the panel and type the code.</p>
      <h3>Privacy</h3>
      <p>The board only ever shows totals. If your laptop screen is showing on the board, press <strong>Hide names</strong> (<kbd>H</kbd>).</p>
      <h3>Shortcuts</h3>
      <table class="help-keys"><tbody>
        <tr><td><kbd>Space</kbd></td><td>Next step</td></tr>
        <tr><td><kbd>H</kbd></td><td>Hide or show names</td></tr>
        <tr><td><kbd>Q</kbd></td><td>Quick question</td></tr>
        <tr><td><kbd>?</kbd></td><td>This help</td></tr>
      </tbody></table>
      <p class="help-tip">If the connection drops you'll see <em>Reconnecting…</em>: keep going, nothing is lost. If the server hiccups, the session is restored automatically.</p>`,
  },
  scanner: {
    title: 'Using the scanner',
    body: `
      <h3>Joining</h3>
      <p>Type the 4-letter code from the teacher's screen, or tap <strong>Scan the code</strong> and point the camera at the QR code there.</p>
      <h3>Sweeping</h3>
      <ol class="help-steps">
        <li>Hold the iPad (or phone) sideways at chest height.</li>
        <li>Pan slowly across each row, pausing a moment on each group of cards.</li>
        <li>A card's box turns <strong style="color:#1f7a4d">green</strong> when it's captured. <strong style="color:#8a5a00">Amber</strong> means it's still being confirmed: slow down. <strong style="color:#b3261e">Red</strong> means the card is tilted too far.</li>
        <li>The numbers along the bottom light up as cards are captured, so you can see who's left. On a phone, the bar at the bottom lists the cards not read yet; tap it to see every number.</li>
      </ol>
      <h3>Remote</h3>
      <p>The green button runs the question from here: Start → Close → Reveal → Next. <em>Reveal now</em> closes and reveals in one step; <em>Reopen</em> lets more students answer.</p>
      <h3>If something goes wrong</h3>
      <ul>
        <li><strong>Camera blocked:</strong> Settings → Safari → Camera → Allow, then reopen the scanner.</li>
        <li><strong>Cards not reading:</strong> move closer, keep a window behind you rather than behind the students, and use matte cards (glossy ones glare). A card that never reads may need a reprint.</li>
        <li><strong>Wi-Fi drops:</strong> keep sweeping. Answers are kept on the iPad or phone and sent when the connection is back.</li>
      </ul>
      <p class="help-tip">Add this page to the Home Screen (Share → Add to Home Screen) so it opens full screen, like an app.</p>`,
  },
  cards: {
    title: 'Printing cards',
    body: `
      <ul>
        <li>Print at <strong>Actual size / 100%</strong> with margins set to <strong>None</strong>, then measure the 1-inch bar: if it isn't exactly 1 inch, the printer scaled the page.</li>
        <li><strong>Large</strong> (one card per page) reads from farther away. <strong>Standard</strong> fits two per page.</li>
        <li><strong>Backs</strong> show the card number big, so students find their own card. Print two-sided with <em>flip on long edge</em>.</li>
        <li>Laminate with <strong>matte</strong> film only. Glossy lamination glares and the scanner misses cards.</li>
        <li>Lost a card? Type its number under <em>Only</em> (or use <em>Reprint</em> on the class page) and print just that one.</li>
      </ul>`,
  },
};

export const HELP_TOPICS = Object.keys(TOPICS);

let dialog = null;

export function openHelp(topic) {
  const t = TOPICS[topic] || TOPICS.home;
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.className = 'help-dialog';
    dialog.setAttribute('aria-labelledby', 'helpTitle');
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); }); // click outside
    document.body.append(dialog);
  }
  dialog.innerHTML = `<div class="help-head"><h2 id="helpTitle">${t.title}</h2><button class="btn small secondary" type="button" data-close>Close</button></div>
    <div class="help-body">${t.body}</div>`;
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  if (!dialog.open) dialog.showModal();
  dialog.querySelector('[data-close]').focus();
}

/** Wire every [data-help] button inside root, and the ? key, to a topic (or a function returning one). */
export function bindHelp(topic, root = document) {
  const current = () => (typeof topic === 'function' ? topic() : topic);
  root.querySelectorAll('[data-help]').forEach((b) => b.addEventListener('click', () => openHelp(b.dataset.help || current())));
  document.addEventListener('keydown', (e) => {
    if (e.key !== '?' || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || document.querySelector('dialog[open]:not(.help-dialog)')) return;
    e.preventDefault();
    openHelp(current());
  });
}
