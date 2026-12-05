import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyQuestion, detectSignals, isFollowUp } from '../src/lib/engine/engine.js';

const kind = (q) => classifyQuestion(q)?.kind ?? null;

test('leading questions', () => {
  for (const q of [
    "Don't you find reconciliation frustrating?",
    'Wouldn\'t a better onboarding plan fix that?',
    'That must be annoying, right?',
    'Surely you want this automated?',
    'How frustrating is that for you?',
    'You must hate the spreadsheet?',
  ]) assert.equal(kind(q), 'leading', q);
  assert.notEqual(kind("Why didn't it work out?"), 'leading');
});

test('pitching questions', () => {
  for (const q of ['Would you use something like that?', 'How much would you pay for it?', 'What do you think of our concept?', 'Do you like our idea?', 'What if our app did the matching for you?']) {
    assert.equal(kind(q), 'pitch', q);
  }
});

test('hypothetical / future questions', () => {
  for (const q of ['If we built a matching engine, would that help?', 'In the future, how likely are you to switch?', 'Imagine you had a magic wand, what changes?', 'Will you need this next year?']) {
    assert.equal(kind(q), 'hypothetical', q);
  }
  assert.equal(kind('Would you walk me through it?'), null, 'polite request is not hypothetical');
  assert.equal(kind('Where would you start?'), null, 'usability task prompt is allowed');
});

test('closed questions and their exceptions', () => {
  assert.equal(kind('Do they all use it?'), 'closed');
  assert.equal(kind('Is that shared with the team?'), 'closed');
  assert.equal(kind('Can you tell me about that?'), null);
  assert.equal(kind('Is it something you control, or does finance?'), null);
  assert.equal(kind('Is it okay if I record?'), null);
  assert.equal(kind('Is there anything else I should have asked?'), null);
});

test('good open questions are not flagged', () => {
  for (const q of ['What does month-end look like for your team?', 'Tell me about the last time that happened.', 'How do you handle combined invoices today?', 'Why was it embarrassing?']) {
    assert.equal(kind(q), null, q);
  }
});

test('participant signals are weighted', () => {
  const s = detectSignals("Honestly, it's a nightmare. We match everything in a spreadsheet.");
  assert.ok(s.score >= 4);
  assert.equal(s.terms[0], 'nightmare');
  assert.equal(s.quote, "Honestly, it's a nightmare.");
  assert.equal(detectSignals('It is fine.').score, 0);
});

test('follow-up markers and echoes', () => {
  assert.ok(isFollowUp('Why was that?'));
  assert.ok(isFollowUp('Walk me through what happened.'));
  assert.ok(isFollowUp('A nightmare? How so?', ['nightmare']));
  assert.ok(isFollowUp('What kinds of mistakes?', ['mistakes']), 'echo of a signal word counts');
  assert.ok(!isFollowUp('Okay. How many invoices do you process?', ['nightmare']));
  assert.ok(!isFollowUp('Got it, 60 hours.', ['60 hours']), 'numbers are not echoes');
});
