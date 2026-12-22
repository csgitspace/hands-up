// Paste-in question format:
//
//   1. What is the powerhouse of the cell?
//   A) Nucleus
//   *B) Mitochondria
//   C) Ribosome
//
// A question is one or more lines of text followed by choice lines "A) ...", "B. ...", "C: ...".
// A "*" before the letter (or before the choice text) marks the correct answer. Question numbers
// ("1." "Q1)") are dropped. Blank lines are optional between questions.

const CHOICE = /^\s*(\*?)\s*([A-Da-d])\s*[).:]\s*(\*?)\s*(.*)$/;
const NUMBER = /^\s*(?:Q(?:uestion)?\s*)?\d+\s*[).:-]\s+/i;

/** @returns {{questions: Array<{text,A,B,C,D,correct}>, errors: Array<{line:number, message:string}>}} */
export function parseQuestions(input) {
  const questions = [];
  const errors = [];
  let cur = null;
  let startLine = 0;

  const finish = () => {
    if (!cur) return;
    const n = questions.length + 1;
    const letters = ['A', 'B', 'C', 'D'].filter((k) => cur[k]);
    if (!cur.text) errors.push({ line: startLine, message: `Question ${n} has choices but no question text.` });
    else if (letters.length < 2) errors.push({ line: startLine, message: `"${cur.text.slice(0, 40)}" needs at least choices A and B.` });
    else if (letters.join('') !== 'ABCD'.slice(0, letters.length)) errors.push({ line: startLine, message: `"${cur.text.slice(0, 40)}" skips a letter (choices must be A, B, C, D in order).` });
    else if (cur.stars > 1) errors.push({ line: startLine, message: `"${cur.text.slice(0, 40)}" has more than one answer marked with *.` });
    else questions.push({ text: cur.text, A: cur.A, B: cur.B, C: cur.C, D: cur.D, correct: cur.correct });
    cur = null;
  };

  String(input || '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const m = CHOICE.exec(line);
    // "A) ..." only counts as a choice once a question has started; otherwise it is question text.
    if (m && cur && cur.text) {
      const letter = m[2].toUpperCase();
      if (cur[letter]) { finish(); return; }
      cur[letter] = m[4].trim();
      if (m[1] || m[3]) { cur.correct = letter; cur.stars++; }
      return;
    }
    if (cur && (cur.A || cur.B)) finish();
    if (!cur) {
      cur = { text: '', A: '', B: '', C: '', D: '', correct: '', stars: 0 };
      startLine = i + 1;
    }
    cur.text = (cur.text ? `${cur.text} ` : '') + line.replace(NUMBER, '');
  });
  finish();
  return { questions, errors };
}
