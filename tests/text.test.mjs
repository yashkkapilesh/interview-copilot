import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, isQuestion, extractQuestions, splitSentences, wordCount, formatClock, truncate, escapeRegExp } from '../src/lib/util/text.js';
import { redactText, redactTurns } from '../src/lib/util/redact.js';

test('escapeHtml escapes all HTML-significant characters', () => {
  assert.equal(escapeHtml(`<script>alert("x")</script>&'`), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&amp;&#39;');
  assert.equal(escapeHtml(null), '');
});

test('escapeRegExp makes user keywords literal', () => {
  assert.ok(new RegExp(escapeRegExp('c++ (beta)?')).test('we use c++ (beta)? daily'));
});

test('sentence splitting and question detection', () => {
  assert.deepEqual(splitSentences('Hi there. How are you? Fine!'), ['Hi there.', 'How are you?', 'Fine!']);
  assert.ok(isQuestion('How do you handle month-end?'));
  assert.ok(isQuestion('what do you do when that happens'), 'interrogative without "?" (speech-to-text)');
  assert.ok(!isQuestion('I do that every day.'));
  assert.ok(isQuestion('Tell me about the last time.'));
  assert.deepEqual(extractQuestions('Great. Why is that? I see.'), ['Why is that?']);
});

test('wordCount, formatClock, truncate', () => {
  assert.equal(wordCount('one two  three - 4'), 4);
  assert.equal(formatClock(65), '01:05');
  assert.equal(formatClock(3725), '1:02:05');
  assert.equal(truncate('a b c d e f g h', 9), 'a b c d…');
});

test('redaction removes emails, phones and listed names', () => {
  const out = redactText('Mail jo@example.com or call +1 415 555 0134, ask Dana.', { names: ['Dana'] });
  assert.equal(out, 'Mail [EMAIL] or call [PHONE], ask [NAME].');
  assert.equal(redactText('We had 6000 invoices in 2025'), 'We had 6000 invoices in 2025');
  const turns = redactTurns([{ speaker: 'Priya', role: 'interviewer', text: 'hi', start: 0, end: 1 }]);
  assert.equal(turns[0].speaker, 'Interviewer');
});
