import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTranscript, parseTimestamp, detectFormat } from '../src/lib/transcript/parse.js';

test('parseTimestamp handles mm:ss, hh:mm:ss and milliseconds', () => {
  assert.equal(parseTimestamp('01:30'), 90);
  assert.equal(parseTimestamp('1:00:05'), 3605);
  assert.equal(parseTimestamp('00:00:01,500'), 1.5);
});

test('plain "Speaker: text" with timestamps, continuation lines and comments', () => {
  const turns = parseTranscript('# a comment: ignored\n[00:00] Priya: Hi there?\nsecond line\n[00:10] Marcus: Hello.');
  assert.equal(turns.length, 2);
  assert.equal(turns[0].text, 'Hi there? second line');
  assert.equal(turns[0].role, 'interviewer');
  assert.equal(turns[1].role, 'participant');
  assert.equal(turns[1].start, 10);
  assert.equal(turns[0].end, 10);
});

test('Otter-style headers and standalone timestamp lines', () => {
  const t = parseTranscript('Interviewer  0:05\nHow do you do it today?\n\nAlex  0:12\nManually, mostly.');
  assert.equal(t.length, 2);
  assert.equal(t[0].start, 5);
  assert.equal(t[1].speaker, 'Alex');
  const t2 = parseTranscript('00:01:00\nKim: How often?\n00:01:30\nLee: Weekly.');
  assert.equal(t2[1].start, 90);
});

test('WebVTT with voice tags merges consecutive cues', () => {
  const vtt = 'WEBVTT\n\n00:00:00.000 --> 00:00:02.000\n<v Sam>How do you</v>\n\n00:00:02.000 --> 00:00:04.000\n<v Sam>close the books?</v>\n\n00:00:05.000 --> 00:00:09.000\n<v Jo>In nine days.</v>\n';
  assert.equal(detectFormat(vtt), 'vtt');
  const t = parseTranscript(vtt, { interviewer: 'sam' });
  assert.equal(t.length, 2);
  assert.equal(t[0].text, 'How do you close the books?');
  assert.equal(t[0].role, 'interviewer');
  assert.equal(t[1].end, 9);
});

test('SRT with "Name: text" lines', () => {
  const srt = '1\n00:00:01,000 --> 00:00:03,000\nAna: Why is that?\n\n2\n00:00:04,000 --> 00:00:06,000\nBo: Because it breaks.\n';
  assert.equal(detectFormat(srt), 'srt');
  const t = parseTranscript(srt);
  assert.equal(t.length, 2);
  assert.equal(t[0].role, 'interviewer', 'most questions per turn wins');
});

test('JSON transcripts (array or {turns}) and invalid JSON shape', () => {
  const t = parseTranscript(JSON.stringify({ turns: [{ speaker: 'Interviewer', text: 'Hi?', start: '00:02' }, { speaker: 'P', text: 'Yo' }] }));
  assert.equal(t[0].start, 2);
  assert.equal(t[0].role, 'interviewer');
  assert.throws(() => parseTranscript('{"nope": 1}'), /turns/);
});

test('estimates times deterministically when missing', () => {
  const a = parseTranscript('A: one two three four five?\nB: six seven');
  const b = parseTranscript('A: one two three four five?\nB: six seven');
  assert.deepEqual(a, b);
  assert.equal(a[1].start, 2);
});

test('rejects oversized input', () => {
  assert.throws(() => parseTranscript('x'.repeat(5 * 1024 * 1024 + 1)), /too large/);
});

test('bundled sample parses with Priya as interviewer', () => {
  const t = parseTranscript(readFileSync(new URL('../src/data/sample-interview.txt', import.meta.url), 'utf8'), { interviewer: 'Priya' });
  assert.ok(t.length > 80);
  assert.ok(t.every((x) => (x.speaker === 'Priya') === (x.role === 'interviewer')));
});
