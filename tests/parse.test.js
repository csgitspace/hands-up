import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuestions } from '../src/sets/parse.js';

test('the handoff format: question, choices, * on the correct one', () => {
  const { questions, errors } = parseQuestions(`1. What is the powerhouse of the cell?
A) Nucleus
*B) Mitochondria
C) Ribosome
D) Golgi body

2) Plants make food by
A. respiration
B. *photosynthesis`);
  assert.deepEqual(errors, []);
  assert.deepEqual(questions, [
    { text: 'What is the powerhouse of the cell?', A: 'Nucleus', B: 'Mitochondria', C: 'Ribosome', D: 'Golgi body', correct: 'B' },
    { text: 'Plants make food by', A: 'respiration', B: 'photosynthesis', C: '', D: '', correct: 'B' },
  ]);
});

test('no blank lines between questions, multi-line question text, lower-case letters, no correct answer', () => {
  const { questions, errors } = parseQuestions(`Q1: Which is a prime
number?
a) 4
b) 7
Which do you prefer?
A: cats
B: dogs`);
  assert.deepEqual(errors, []);
  assert.equal(questions.length, 2);
  assert.equal(questions[0].text, 'Which is a prime number?');
  assert.equal(questions[0].correct, '');
  assert.equal(questions[1].A, 'cats');
});

test('problems are reported with line numbers and the good questions are kept', () => {
  const { questions, errors } = parseQuestions(`Only one choice?
A) lonely

Two stars?
*A) one
*B) two

Skips C
A) a
B) b
D) d

Good one
A) yes
B) no`);
  assert.equal(questions.length, 1);
  assert.equal(questions[0].text, 'Good one');
  assert.deepEqual(errors.map((e) => e.line), [1, 4, 8]);
});

test('a line that looks like a choice before any question is question text', () => {
  const { questions } = parseQuestions(`A. Lincoln was the
A) 15th president
*B) 16th president`);
  assert.equal(questions[0].text, 'A. Lincoln was the');
  assert.equal(questions[0].correct, 'B');
});

test('empty input', () => {
  assert.deepEqual(parseQuestions(''), { questions: [], errors: [] });
});
