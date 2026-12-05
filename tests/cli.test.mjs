import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCli, SAMPLE_PATH } from '../bin/interview-copilot-cli.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = join(ROOT, 'bin/interview-copilot-cli.mjs');

function run(args, stdin) {
  let out = '';
  let err = '';
  const code = runCli(args, { out: (s) => (out += s), err: (s) => (err += s), stdin: stdin ? () => stdin : undefined });
  return { code, out, err };
}

test('--help, --version and usage errors', () => {
  assert.match(run(['--help']).out, /Usage:/);
  assert.equal(run(['-v']).out.trim(), '0.1.0');
  assert.equal(run([]).code, 1);
  assert.equal(run(['--bogus']).code, 1);
  assert.equal(run(['--demo', '--format', 'pdf']).code, 1);
  assert.equal(run(['--demo', '--template', 'nope']).code, 1);
  assert.equal(run(['does-not-exist.txt']).code, 1);
});

test('--demo text output is deterministic', () => {
  let colored = '';
  const a = run(['--demo']);
  assert.equal(a.code, 0);
  assert.match(a.out, /Score \d+\/100/);
  assert.match(a.out, /^Decision process never came up$/m);
  assert.match(a.out, /Decision process\s+never came up/);
  assert.ok(!a.out.includes('\x1b['), 'no colour unless asked');
  assert.ok(a.out.split('\n').every((l) => [...l].length <= 80), 'fits 80 columns');
  const c = runCli(['--demo'], { out: (s) => (colored += s), err: () => {}, color: true });
  assert.equal(c, 0);
  assert.match(colored, /\x1b\[1;38;5;63m36\/100\x1b\[0m/);
  assert.equal(run(['--demo']).out, a.out);
});

test('formats: json, md, html, svg, card; stdin input', () => {
  const j = JSON.parse(run(['--demo', '-f', 'json']).out);
  assert.equal(j.tool, 'interview-copilot');
  assert.match(run(['--demo', '-f', 'md']).out, /^# Demo/);
  assert.match(run(['--demo', '-f', 'html']).out, /Content-Security-Policy/);
  assert.match(run(['--demo', '-f', 'svg']).out, /^<svg/);
  assert.match(run(['--demo', '-f', 'card']).out, /^<svg/);
  const s = run(['-', '-f', 'json'], 'Me: Would you use it?\nThem: Sure.');
  assert.equal(JSON.parse(s.out).counts.pitch, 1);
});

test('gating exit codes: --fail-under and --max-warnings', () => {
  assert.equal(run(['--demo', '--fail-under', '99']).code, 2);
  assert.equal(run(['--demo', '--fail-under', '1']).code, 0);
  assert.equal(run(['--demo', '--max-warnings', '0']).code, 2);
});

test('custom topics, redaction and --out-dir', () => {
  const dir = mkdtempSync(join(tmpdir(), 'icp-'));
  const topics = join(dir, 'topics.json');
  writeFileSync(topics, JSON.stringify([{ label: 'Freight', keywords: ['freight'] }]));
  const r = run([SAMPLE_PATH, '-i', 'Priya', '--topics', topics, '--redact', '--names', 'Dana', '--include-transcript', '-f', 'json']);
  const j = JSON.parse(r.out);
  assert.equal(j.coverage[0].label, 'Freight');
  const text = JSON.stringify(j.turns);
  assert.ok(!text.includes('Dana') && !text.includes('marcus.chen@example.com'));
  assert.ok(text.includes('[NAME]') && text.includes('[EMAIL]'));
  const outDir = join(dir, 'out');
  assert.equal(run(['--demo', '--out-dir', outDir]).code, 0);
  assert.equal(readdirSync(outDir).length, 5);
  const html = readFileSync(join(outDir, 'demo.report.html'), 'utf8');
  assert.ok(!html.includes('<script'));
  assert.match(html, /@font-face\{font-family:"Schibsted Grotesk";src:url\(data:font\/woff2;base64,[A-Za-z0-9+/=]{1000,}\)/, 'fonts embedded');
  const card = readFileSync(join(outDir, 'demo.card.svg'), 'utf8');
  assert.match(card, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="1200" height="630" viewBox="0 0 1200 630"/);
  assert.ok(!card.includes('JetBrains'), 'card embeds only the sans');
});

test('the bin runs as a real process', () => {
  const out = execFileSync(process.execPath, [BIN, '--demo', '-f', 'json'], { encoding: 'utf8' });
  assert.ok(JSON.parse(out).score >= 0);
  const fail = spawnSync(process.execPath, [BIN, '--demo', '--fail-under', '100']);
  assert.equal(fail.status, 2);
});

test('examples/discovery-interview.txt is the bundled demo transcript', () => {
  assert.equal(readFileSync(join(ROOT, 'examples/discovery-interview.txt'), 'utf8'), readFileSync(SAMPLE_PATH, 'utf8'));
});
