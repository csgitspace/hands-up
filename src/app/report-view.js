// Session report: class score, results by question, most-missed questions, the student grid, and
// CSV exports (one row per student, or every saved response).

import { teacherApi } from '../auth.js';
import { esc, busy, plural } from './ui.js';
import { percentBars } from './charts.js';
import { downloadCsv, fileSlug } from './csv.js';

const LETTERS = ['A', 'B', 'C', 'D'];
const pct = (v) => (v === null || v === undefined ? '–' : `${Math.round(v)}%`);

function duration(a, b) {
  if (!a || !b) return '';
  const min = Math.round((new Date(b) - new Date(a)) / 60000);
  return min < 1 ? 'under a minute' : plural(min, 'minute');
}

export async function renderReport(el, sessionId) {
  el.innerHTML = '<p class="muted">Loading the report…</p>';
  const { report: r } = await teacherApi('getSessionReport', { sessionId });
  const s = r.session;
  const t = r.totals;
  const missed = r.questions.filter((q) => q.pctCorrect !== null && q.pctCorrect < 100).sort((a, b) => a.pctCorrect - b.pctCorrect).slice(0, 3);
  const date = new Date(s.startedAt).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

  el.innerHTML = `
    <a class="back no-print" href="${s.classId ? `#/class/${esc(s.classId)}` : '#/'}">‹ ${s.classId ? 'Class' : 'Home'}</a>
    <div class="report-cover">
      <p class="eyebrow">Session report</p>
      <h1>${esc(s.className || 'Class')}</h1>
      <p class="sub">${esc(s.setTitle)} · ${esc(date)} · ${esc(new Date(s.startedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))}${duration(s.startedAt, s.endedAt) ? ` · ${duration(s.startedAt, s.endedAt)}` : ''}</p>
    </div>
    ${r.purged ? `<div class="callout" style="margin-top:14px">Student-level answers for this session were removed at the end of the school year, under the district's retention policy. The class and per-question results are kept.</div>` : ''}
    <div class="row no-print" style="margin:14px 0 18px">
      ${r.purged ? '' : `<button class="btn" id="btnCsvWide" type="button">Download CSV (one row per student)</button>
      <button class="btn secondary" id="btnCsvLong" type="button">Download CSV (every answer)</button>`}
      <button class="btn secondary" id="btnPrint" type="button">Print</button>
    </div>

    <div class="kpis">
      <div class="kpi"><div class="k">Class score</div><div class="v">${pct(t.correctPct)}</div><div class="s">${t.correctPct === null ? 'no answer key' : 'of answers were right'}</div></div>
      <div class="kpi"><div class="k">Participation</div><div class="v">${pct(t.participationPct)}</div><div class="s">of students answered, on average</div></div>
      <div class="kpi"><div class="k">Questions</div><div class="v">${t.questions}</div><div class="s">asked</div></div>
      <div class="kpi"><div class="k">Students</div><div class="v">${t.students}</div><div class="s">in the class</div></div>
    </div>

    <section class="card avoid-break" style="margin-top:18px">
      <div class="card-head"><h2>Correct by question</h2><span class="muted">Share of students who answered that chose the right answer</span></div>
      <div id="qbars"></div>
    </section>

    ${missed.length ? `<section class="card avoid-break" style="margin-top:18px">
      <h2>Most missed</h2>
      <ol class="missed">${missed.map((q) => `<li><span class="step-num">${q.n}</span><div>
        <strong>${esc(q.text)}</strong>
        <div class="muted">${pct(q.pctCorrect)} correct (${q.right} of ${q.answered}). Answer: <strong>${q.correct}</strong>${q.choices[q.correct] ? ` ${esc(q.choices[q.correct])}` : ''}.</div>
        ${q.topWrong ? `<div class="tip-callout">Most common wrong answer: <strong>${q.topWrong.letter}</strong>${q.topWrong.text ? ` "${esc(q.topWrong.text)}"` : ''}, chosen by ${plural(q.topWrong.count, 'student')}. Worth a quick reteach.</div>` : ''}
      </div></li>`).join('')}</ol>
    </section>` : ''}

    ${r.purged ? '' : `<section class="card" style="margin-top:18px">
      <div class="card-head"><h2>Students</h2>
        <span class="grid-legend"><span class="gl right">B<span aria-hidden="true">✓</span></span> correct <span class="gl wrong">C<span aria-hidden="true">✗</span></span> incorrect <span class="gl">–</span> no answer</span></div>
      <div style="overflow-x:auto"><table class="data grid-table">
        <thead><tr><th>Card</th><th>Student</th>${r.questions.map((q) => `<th class="num" title="${esc(q.text)}">Q${q.n}</th>`).join('')}<th class="num">Score</th></tr></thead>
        <tbody>${r.students.map((st) => `<tr><td class="num">${st.card ?? ''}</td><td>${esc(st.name)}</td>
          ${st.answers.map((a, i) => {
            const q = r.questions[i];
            if (!a) return '<td class="gc">–</td>';
            if (!q.correct) return `<td class="gc">${a}</td>`;
            const right = a === q.correct;
            return `<td class="gc ${right ? 'right' : 'wrong'}" aria-label="${a}, ${right ? 'correct' : 'incorrect'}">${a}<span aria-hidden="true">${right ? '✓' : '✗'}</span></td>`;
          }).join('')}
          <td class="num"><strong>${st.judged ? `${st.right}/${st.judged}` : '–'}</strong></td></tr>`).join('')}</tbody>
      </table></div>
    </section>`}

    <section class="card" style="margin-top:18px">
      <h2>Question details</h2>
      <div style="overflow-x:auto"><table class="data">
        <thead><tr><th>#</th><th>Question</th><th>Key</th>${LETTERS.map((L) => `<th class="num">${L}</th>`).join('')}<th class="num">Answered</th><th class="num">Correct</th></tr></thead>
        <tbody>${r.questions.map((q) => `<tr><td>${q.n}</td><td>${esc(q.text)}</td><td>${q.correct || '–'}</td>
          ${LETTERS.map((L) => `<td class="num">${q.correct === L ? `<strong>${q.counts[L]}</strong>` : q.counts[L]}</td>`).join('')}
          <td class="num">${q.answered}/${t.students}</td><td class="num">${pct(q.pctCorrect)}</td></tr>`).join('')}</tbody>
      </table></div>
    </section>`;

  percentBars(el.querySelector('#qbars'), r.questions.map((q) => ({
    label: `Q${q.n}`,
    value: q.pctCorrect,
    empty: 'no key',
    tip: [
      { text: q.pctCorrect === null ? `${q.answered} answered (no answer key)` : `${pct(q.pctCorrect)} correct · ${q.right} of ${q.answered}`, strong: true },
      { text: q.text.length > 90 ? `${q.text.slice(0, 90)}…` : q.text },
      ...(q.topWrong ? [{ text: `Most common wrong answer: ${q.topWrong.letter} (${q.topWrong.count})` }] : []),
    ],
  })));

  const slug = fileSlug(s.className || 'class', s.startedAt.slice(0, 10));
  if (!r.purged) el.querySelector('#btnCsvWide').addEventListener('click', () => {
    const head = ['Card', 'Student', ...r.questions.map((q) => `Q${q.n}`), 'Correct', 'Answered', 'Score %'];
    const key = ['', 'Answer key', ...r.questions.map((q) => q.correct || ''), '', '', ''];
    const text = ['', 'Question', ...r.questions.map((q) => q.text), '', '', ''];
    const rows = r.students.map((st) => [st.card ?? '', st.name, ...st.answers, st.right, st.answered, st.pct ?? '']);
    downloadCsv(`${slug}-by-student.csv`, [head, text, key, ...rows]);
  });
  const long = el.querySelector('#btnCsvLong');
  if (long) long.addEventListener('click', () => busy(long, async () => {
    const { rows } = await teacherApi('getSessionResponses', { sessionId });
    downloadCsv(`${slug}-responses.csv`, [
      ['Question', 'Question ID', 'Card', 'Student', 'Answer', 'Correct', 'First seen', 'Final answer at'],
      ...rows.map((x) => [x.question, x.questionId, x.card, x.student, x.answer, x.correct, x.firstSeenAt, x.finalAt]),
    ]);
  }, 'Preparing…'));
  el.querySelector('#btnPrint').addEventListener('click', () => window.print());
}
