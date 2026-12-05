import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InterviewEngine } from '../src/lib/engine/engine.js';
import { buildSummary, computeScore, buildHeatmap, scoreBand } from '../src/lib/report/summary.js';
import { toHtml, toMarkdown, toJson, toText, heatmapSvg, shareCardSvg, badgeUrl, heatColor, REPORT_CSP, heatmapModel, keyFigures, wrapText } from '../src/lib/report/export.js';
import { heatLevel, legendSteps, fitLines, fitWidth, textWidth, finding, context, fontFaceCss, RAMP } from '../src/lib/report/design.js';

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
  assert.equal(heatColor(0, 5), 'none');
  assert.equal(heatColor(5, 5), RAMP[5]);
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

test('heat levels are 5 flat steps; legend ranges cover 1..max', () => {
  assert.equal(heatLevel(0, 5), 0);
  assert.deepEqual([1, 2, 3, 4, 5].map((v) => heatLevel(v, 5)), [1, 2, 3, 4, 5]);
  assert.equal(heatLevel(1, 20), 1);
  assert.equal(heatLevel(20, 20), 5);
  assert.equal(heatLevel(3, 0), 0);
  assert.deepEqual(legendSteps(2), [{ level: 3, label: '1' }, { level: 5, label: '2' }]);
  const l = legendSteps(12);
  assert.equal(l.length, 5);
  assert.equal(l[0].label, '1–2');
  assert.equal(l[4].label.split('–').pop(), '12');
});

test('fitLines wraps to the measure, shrinks, then truncates with an ellipsis', () => {
  const short = fitLines('Decision process never came up', { maxWidth: 492, sizes: [64, 56, 48], maxLines: 2 });
  assert.ok(short.lines.length <= 2 && !short.truncated);
  for (const line of short.lines) assert.ok(textWidth(line, short.size, 800) <= 492);
  const long = fitLines('Budget ownership and procurement approval steps across regional finance teams never came up', { maxWidth: 492, sizes: [64, 56, 48], maxLines: 2 });
  assert.equal(long.size, 48);
  assert.equal(long.lines.length, 2);
  assert.ok(long.truncated && long.lines[1].endsWith('…'));
  for (const line of long.lines) assert.ok(textWidth(line, 48, 800) <= 492);
  assert.equal(fitWidth('Short', 200, 16), 'Short');
  const cut = fitWidth('A very long topic label that will not fit', 120, 16);
  assert.ok(cut.endsWith('…') && textWidth(cut, 16) <= 120);
  const w = wrapText('one two three four five six seven', 12, 2);
  assert.equal(w.length, 2);
  assert.equal(w[0], 'one two');
  assert.ok(w[1].endsWith('…') && w[1].length <= 12);
});

test('the finding names the gap first, then talk ratio, then follow-ups', () => {
  const base = { heatmap: { rows: [{ label: 'Pricing', covered: true }, { label: 'Decision', covered: true }] }, talkRatioPct: 20, followUps: { asked: 3, missed: 1 }, detectionsTotal: 2, duration: '12:00', durationSec: 720, questions: 10 };
  assert.equal(finding(base), 'Every topic covered in 12 minutes');
  assert.equal(finding({ ...base, heatmap: { rows: [{ label: 'Pricing', covered: true }, { label: 'Decision', covered: false }] } }), 'Decision never came up');
  assert.equal(finding({ ...base, heatmap: { rows: [{ label: 'A', covered: false }, { label: 'B', covered: false }, { label: 'C', covered: true }] } }), '2 of 3 topics never came up');
  assert.equal(finding({ ...base, talkRatioPct: 60 }), 'You did 60% of the talking');
  assert.equal(finding({ ...base, followUps: { asked: 1, missed: 4 } }), '4 of 5 signals went unexplored');
  assert.equal(finding({ ...base, followUps: { asked: 0, missed: 1 } }), 'The one signal got no follow-up');
  assert.equal(finding({ ...base, detectionsTotal: 0 }), 'Every topic covered, nothing flagged');
  assert.match(context(base), /^A 12-minute interview with 10 questions\. You talked 20%/);
});

test('share card is 1200x630 at full size, full-bleed, fitted and escaped', () => {
  const s = buildSummary(sampleSnap(), { title: `T ${XSS}` });
  const svg = shareCardSvg(s, { fonts: { sans: 'AAAA' } });
  assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="1200" height="630" viewBox="0 0 1200 630"/);
  assert.match(svg, /<rect width="1200" height="630" fill="#FFFFFF"\/>/);
  assert.ok(svg.includes('url(data:font/woff2;base64,AAAA)'));
  assert.ok(!svg.includes('<img') && !svg.includes('<script'));
  assert.ok(svg.includes('Never came up'));
  assert.ok(svg.includes('github.com/yashkkapilesh/interview-copilot'));
  assert.throws(() => fontFaceCss({ sans: '"><script>' }));
});

test('HTML report: finding title, inline key figures, heatmap table, footer lockup, dark mode', () => {
  const s = buildSummary(sampleSnap(), { title: 'Demo' });
  const html = toHtml(s);
  assert.match(html, /<h1>Decision never came up<\/h1>/);
  assert.match(html, /<table class="hm"/);
  assert.match(html, /class="gap" colspan="\d+">Never came up/);
  assert.match(html, /prefers-color-scheme:dark/);
  assert.match(html, /:root\[data-theme=dark\]/);
  assert.match(html, /<b>interview-copilot<\/b><span>Part of the PM tools family<\/span><span>github.com\/yashkkapilesh\/interview-copilot<\/span>/);
  assert.equal(keyFigures(s).length, 5);
  const m = heatmapModel(s);
  assert.equal(m.rows.length, 2);
  assert.ok(m.flags.every((f) => f.x >= 0 && f.x <= 1));
});
