import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InterviewEngine } from '../src/lib/engine/engine.js';
import { buildSummary, computeScore, buildHeatmap, scoreBand } from '../src/lib/report/summary.js';
import { toHtml, toMarkdown, toJson, toText, heatmapSvg, shareCardSvg, badgeUrl, heatColor, REPORT_CSP } from '../src/lib/report/export.js';

const XSS = '<img src=x onerror=alert(1)>';

function sampleSnap() {
  const e = new InterviewEngine({
    topics: [
      { label: `Pricing ${XSS}`, keywords: ['price'] },
      { label: 'Decision', keywords: ['decide'] },
    ],
  });
  e.addSegment({ speaker: `Eve ${XSS}`, role: 'interviewer', text: `Don't you love ${XSS}?`, start: 0, end: 5 });
  e.addSegment({ speaker: 'Pat', role: 'participant', text: 'The price is a nightmare.', start: 5, end: 400 });
  e.end();
  return e.snapshot();
}

test('score is deterministic and penalties are capped', () => {
  const snap = sampleSnap();
  const a = computeScore(snap);
  assert.deepEqual(a, computeScore(snap));
  assert.ok(a.score >= 0 && a.score <= 100);
  const leading = a.breakdown.find((b) => b.id === 'leading');
  assert.equal(leading.penalty, 6);
  const many = { ...snap, detections: Array.from({ length: 20 }, (_, i) => ({ ...snap.detections[0], id: i, kind: 'leading' })) };
  assert.equal(computeScore(many).breakdown.find((b) => b.id === 'leading').penalty, 24);
  assert.equal(scoreBand(90), 'Strong');
  assert.equal(scoreBand(10), 'Needs work');
});

test('heatmap buckets hits into whole-minute segments', () => {
  const hm = buildHeatmap(sampleSnap(), { segments: 3 });
  assert.equal(hm.segmentSec, 180);
  assert.equal(hm.labels[0], '0-3m');
  assert.equal(hm.rows[0].cells[0], 1);
  assert.equal(hm.rows[1].cells.reduce((a, b) => a + b, 0), 0);
  assert.equal(heatColor(0, 5), '#f1f5f9');
});

test('HTML export is escaped, has a strict CSP, no scripts, and omits the transcript by default', () => {
  const s = buildSummary(sampleSnap(), { title: `T ${XSS}` });
  const html = toHtml(s);
  assert.ok(html.includes(`content="${REPORT_CSP}"`));
  assert.ok(!html.includes('<img'), 'payload must be escaped');
  assert.ok(!/<script/i.test(html));
  assert.ok(!html.includes('Pat</b>'));
  assert.ok(html.includes('Transcript not included'));
  const withT = toHtml(s, { includeTranscript: true });
  assert.ok(withT.includes('The price is a nightmare.'));
  assert.ok(!withT.includes('<img'));
});

test('SVG outputs are escaped and self-contained', () => {
  const s = buildSummary(sampleSnap());
  for (const svg of [heatmapSvg(s), shareCardSvg(s)]) {
    assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
    assert.ok(!svg.includes('<img'));
    assert.ok(!/href=|<script|@import|url\(/i.test(svg));
  }
});

test('JSON, Markdown and text exports; badge URL', () => {
  const s = buildSummary(sampleSnap());
  const j = JSON.parse(toJson(s));
  assert.equal(j.tool, 'interview-copilot');
  assert.equal(j.turns, undefined, 'transcript excluded by default');
  assert.equal(JSON.parse(toJson(s, { includeTranscript: true })).turns.length, 2);
  const md = toMarkdown(s);
  assert.match(md, /## Coverage heatmap/);
  assert.ok(!md.includes('nightmare.'), 'no transcript text in markdown by default');
  assert.match(toText(s), /Score \d+\/100/);
  assert.match(badgeUrl(s), /^https:\/\/img\.shields\.io\/badge\/interview%20score-\d+%2F100-\w+$/);
});
