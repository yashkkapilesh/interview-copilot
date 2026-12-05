import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { InterviewEngine, analyzeTurns } from '../src/lib/engine/engine.js';
import { RateLimiter } from '../src/lib/engine/ratelimit.js';
import { getTemplate } from '../src/lib/engine/templates.js';
import { parseTranscript } from '../src/lib/transcript/parse.js';

const I = (text, start) => ({ speaker: 'Me', role: 'interviewer', text, start, end: start + 4 });
const P = (text, start) => ({ speaker: 'Them', role: 'participant', text, start, end: start + 6 });

test('leading question surfaces a nudge immediately', () => {
  const e = new InterviewEngine();
  const out = e.addSegment(I("Don't you hate invoices?", 0));
  assert.equal(out.length, 1);
  assert.equal(out[0].kind, 'leading');
  assert.equal(out[0].quote, "Don't you hate invoices?");
});

test('missed follow-up is detected when the interviewer moves on', () => {
  const e = new InterviewEngine({ quietness: 'chatty' });
  e.addSegment(P("It's a nightmare, we do it all in a spreadsheet.", 0));
  e.addSegment(I('Okay. How many people are on your team?', 10));
  e.addSegment(P('Four.', 16));
  const snap = e.snapshot();
  assert.equal(snap.followUps.missed, 1);
  const missed = snap.detections.find((d) => d.kind === 'missed-follow-up');
  assert.ok(missed);
  assert.equal(missed.term, 'nightmare');
  assert.equal(missed.surfaced, false, 'not shown live because "ask why" was already shown');
});

test('a real follow-up is counted, and backchannels do not resolve the signal', () => {
  const e = new InterviewEngine();
  e.addSegment(P('I was furious when the macros broke.', 0));
  e.addSegment(I('Mm-hmm.', 8));
  e.addSegment(P('Really furious.', 10));
  e.addSegment(I('Why furious?', 20));
  e.addSegment(P('Because...', 25));
  assert.deepEqual(e.snapshot().followUps, { asked: 1, missed: 0 });
});

test('stacked questions and consecutive closed questions', () => {
  const e = new InterviewEngine({ quietness: 'chatty' });
  e.addSegment(I('Is it shared? Do they all use it?', 0));
  e.addSegment(P('Yes.', 5));
  const kinds = e.snapshot().detections.map((d) => d.kind);
  assert.deepEqual(kinds.filter((k) => k === 'closed').length, 2);
  assert.ok(kinds.includes('stacked'));
  const closed = e.snapshot().detections.filter((d) => d.kind === 'closed');
  assert.equal(closed[0].surfaced, false, 'first closed question stays quiet');
});

test('"Tell me about X. What happened?" is not stacked', () => {
  const e = new InterviewEngine();
  e.addSegment(I('Tell me about the duplicate. What happened?', 0));
  e.addSegment(P('So...', 5));
  assert.ok(!e.snapshot().detections.some((d) => d.kind === 'stacked'));
});

test('pitch statements and pitch monologues are flagged once per turn', () => {
  const e = new InterviewEngine();
  e.addSegment(I("We're building a tool that matches invoices automatically.", 0));
  const words = Array(95).fill('word').join(' ');
  e.addSegment(P('ok', 10));
  e.addSegment(I(`Let me show you. ${words}. What do you think of our concept?`, 20));
  e.addSegment(P('Nice.', 80));
  const pitches = e.snapshot().detections.filter((d) => d.kind === 'pitch');
  assert.equal(pitches.length, 2);
});

test('long non-pitch turn is a monologue', () => {
  const e = new InterviewEngine();
  e.addSegment(I(`So ${Array(100).fill('context').join(' ')}.`, 0));
  e.addSegment(P('ok', 60));
  assert.ok(e.snapshot().detections.some((d) => d.kind === 'monologue'));
});

test('same-speaker segments close together merge into one turn', () => {
  const e = new InterviewEngine();
  e.addSegment({ speaker: 'Me', role: 'interviewer', text: 'Why is', start: 0, end: 1 });
  e.addSegment({ speaker: 'Me', role: 'interviewer', text: 'that?', start: 2, end: 3 });
  assert.equal(e.snapshot().turns.length, 1);
  assert.equal(e.snapshot().turns[0].text, 'Why is that?');
});

test('talk ratio gauge and nudge', () => {
  const e = new InterviewEngine({ talkRatioMinSec: 0, talkRatioMinWords: 20 });
  const out = e.addSegment(I(Array(40).fill('talk').join(' ') + '.', 0));
  e.addSegment(P('ok sure', 20));
  assert.ok(e.talkRatio() > 0.9);
  assert.ok(out.some((d) => d.kind === 'talk-ratio'));
});

test('coverage tracks topics and reminds about gaps after the configured time', () => {
  const topics = [
    { label: 'Pricing', keywords: ['price', 'budget'] },
    { label: 'Decision process', keywords: ['decide', 'sign off'] },
  ];
  const e = new InterviewEngine({ topics, coverageReminderSec: 60, plannedDurationSec: 0 });
  e.addSegment(P('Our budget is small and prices went up.', 0));
  assert.deepEqual(e.tick(30), []);
  const out = e.tick(61);
  assert.equal(out.length, 1);
  assert.equal(out[0].kind, 'coverage');
  assert.match(out[0].message, /Decision process/);
  const snap = e.snapshot();
  assert.equal(snap.coverage[0].covered, true);
  assert.equal(snap.coverage[0].hits, 2);
  assert.equal(snap.coveragePct, 0.5);
});

test('wrap-up reminder fires once near the planned end', () => {
  const e = new InterviewEngine({ topics: [{ label: 'Pricing', keywords: ['price'] }], plannedDurationSec: 600, wrapUpSec: 120, coverageReminderSec: 9999 });
  const out = e.tick(500);
  assert.equal(out[0].kind, 'wrap-up');
  assert.match(out[0].message, /Pricing/);
  assert.deepEqual(e.tick(560).filter((d) => d.kind === 'wrap-up'), []);
});

test('rate limiter keeps it quiet but still records detections', () => {
  const e = new InterviewEngine({ quietness: 'quiet' });
  e.addSegment(I('Would you use it?', 0));
  e.addSegment(P('Maybe.', 5));
  e.addSegment(I('Would you pay for it?', 10));
  e.addSegment(P('Maybe.', 15));
  const snap = e.snapshot();
  assert.equal(snap.detections.filter((d) => d.kind === 'pitch').length, 2);
  assert.equal(snap.nudges.length, 1);
});

test('RateLimiter: global gap, per-kind cooldown, window cap, priority', () => {
  const r = new RateLimiter({ globalGapSec: 30, perKindCooldownSec: 100, maxPerWindow: 2, windowSec: 300, kindCooldownSec: {} });
  assert.ok(r.allow('a', 0));
  assert.ok(!r.allow('b', 10), 'global gap');
  assert.ok(r.allow('b', 11, true), 'priority needs a third of the gap');
  assert.ok(!r.allow('a', 60), 'kind cooldown');
  assert.ok(!r.allow('c', 200), 'window cap of 2');
  assert.ok(r.allow('c', 320), 'window rolled over');
});

test('ended engine ignores input; snapshot exposes the open turn', () => {
  const e = new InterviewEngine();
  e.addSegment(I('How so?', 0));
  assert.equal(e.snapshot().turns.length, 1);
  e.end(10);
  assert.deepEqual(e.addSegment(P('late', 20)), []);
  assert.equal(e.snapshot().ended, true);
});

test('demo transcript: deterministic results with the expected highlights', () => {
  const text = readFileSync(new URL('../src/data/sample-interview.txt', import.meta.url), 'utf8');
  const run = () => analyzeTurns(parseTranscript(text, { interviewer: 'Priya' }), { topics: getTemplate('discovery').topics });
  const a = run();
  const b = run();
  assert.deepEqual(a, b);
  const kinds = new Set(a.detections.map((d) => d.kind));
  for (const k of ['leading', 'pitch', 'hypothetical', 'closed', 'stacked', 'missed-follow-up', 'ask-why', 'coverage']) assert.ok(kinds.has(k), k);
  const decision = a.coverage.find((c) => c.id === 'decision-process');
  assert.equal(decision.covered, false);
  assert.ok(a.talkRatio > 0.25 && a.talkRatio < 0.45);
  assert.ok(a.nudges.length <= 15, 'stays quiet: at most ~1 nudge per 1.5 minutes');
});
