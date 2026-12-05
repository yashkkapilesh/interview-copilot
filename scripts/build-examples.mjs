#!/usr/bin/env node
// @ts-check
/**
 * Regenerate examples/output/* by running the real CLI on examples/*.
 * Run: npm run examples
 */
import { copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { runCli, SAMPLE_PATH } from '../bin/interview-copilot-cli.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ex = (/** @type {string} */ p) => join(ROOT, 'examples', p);
const io = { out: () => {}, err: (/** @type {string} */ s) => process.stderr.write(s) };

// The demo transcript is also the main example input.
copyFileSync(SAMPLE_PATH, ex('discovery-interview.txt'));

const runs = [
  ['examples/discovery-interview.txt', '--interviewer', 'Priya', '--title', 'Customer discovery: AP month-end', '--out-dir', 'examples/output', '--include-transcript'],
  ['examples/stakeholder-interview.vtt', '--template', 'stakeholder', '--interviewer', 'Sam', '--title', 'Stakeholder: Head of Finance Ops', '--out-dir', 'examples/output'],
  ['examples/churn-interview.json', '--template', 'churn', '--title', 'Churn interview (redacted)', '--redact', '--names', 'Elena,Brightline', '--out-dir', 'examples/output'],
  ['examples/usability-session.txt', '--topics', 'examples/custom-topics.txt', '--interviewer', 'Moderator', '--title', 'Usability test with custom topics', '--out-dir', 'examples/output'],
];
process.chdir(ROOT);
for (const args of runs) {
  const code = runCli(args, io);
  if (code !== 0) {
    console.error(`failed: ${args.join(' ')}`);
    process.exit(code);
  }
  console.log(`ok: ${args[0]}`);
}
