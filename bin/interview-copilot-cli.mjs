#!/usr/bin/env node
// @ts-check
/**
 * interview-copilot CLI: run the same deterministic nudge engine the Chrome
 * extension uses on a saved transcript, offline. No network, no keys.
 */
import { readFileSync, writeFileSync, mkdirSync, statSync, realpathSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { parseTranscript } from '../src/lib/transcript/parse.js';
import { analyzeTurns } from '../src/lib/engine/engine.js';
import { getTemplate, TEMPLATES } from '../src/lib/engine/templates.js';
import { normalizeTopics, parseTopicsText } from '../src/lib/engine/coverage.js';
import { buildSummary } from '../src/lib/report/summary.js';
import { toHtml, toMarkdown, toJson, toText, heatmapSvg, shareCardSvg, badgeUrl } from '../src/lib/report/export.js';
import { redactTurns } from '../src/lib/util/redact.js';
import { MAX_INPUT_CHARS } from '../src/lib/util/text.js';

export const VERSION = '0.1.0';
export const SAMPLE_PATH = fileURLToPath(new URL('../src/data/sample-interview.txt', import.meta.url));
const FONT_DIR = fileURLToPath(new URL('../src/assets/fonts/', import.meta.url));

/** @type {{ sans?: string, mono?: string } | undefined} */
let fontCache;
/**
 * Bundled WOFF2 fonts as base64, embedded in HTML and SVG exports so they
 * render the same everywhere without any network request.
 */
export function loadFonts() {
  if (fontCache) return fontCache;
  /** @param {string} name */
  const read = (name) => {
    try {
      return readFileSync(join(FONT_DIR, name)).toString('base64');
    } catch {
      return undefined;
    }
  };
  fontCache = { sans: read('schibsted-grotesk.woff2'), mono: read('jetbrains-mono.woff2') };
  return fontCache;
}

const HELP = `interview-copilot ${VERSION}
Score a customer or stakeholder interview transcript with deterministic rules:
leading / hypothetical / pitching / closed / stacked questions, talk ratio,
missed follow-ups and checklist coverage (with a topics x time heatmap).

Usage:
  interview-copilot <transcript> [options]
  interview-copilot --demo [options]        # bundled sample, no key needed

Input formats: "Speaker: text" (optionally [mm:ss] timestamps), Otter-style,
WebVTT (Zoom/Teams/Meet), SRT, JSON ([{speaker,text,start}]). Use - for stdin.

Options:
  -i, --interviewer NAME[,NAME]  Who is interviewing (substring match). Default: auto-detect
  -t, --template ID              Coverage template: ${TEMPLATES.map((t) => t.id).join(' | ')} (default discovery)
      --topics FILE              Custom topics: JSON [{"label","keywords":[...]}] or "Label: kw, kw" lines
  -f, --format FMT               text | json | md | html | svg (heatmap) | card (share card)  (default text)
  -o, --out FILE                 Write the report to FILE instead of stdout
      --out-dir DIR              Write every format (html, md, json, heatmap svg, card svg) to DIR
      --include-transcript       Include the transcript in html/md/json exports (off by default)
      --redact                   Redact emails and phone numbers (and --names) before analysis
      --names A,B                Names to redact (with --redact)
      --title TEXT               Report title
      --segments N               Heatmap time segments (default 6)
      --quietness LEVEL          quiet | normal | chatty: which nudges would have been shown live
      --planned-minutes N        Planned interview length for the wrap-up reminder (default 30)
      --reminder-minutes N       When "you haven't covered X" nudges start (default 10)
      --fail-under N             Exit 2 if the score is below N (CI gating)
      --max-warnings N           Exit 2 if more than N issues are detected
  -h, --help                     Show help
  -v, --version                  Show version

Exit codes: 0 ok, 1 usage or input error, 2 gate failed (--fail-under / --max-warnings).
Privacy: runs fully offline. Nothing is sent anywhere.
Colour: the text report uses colour on a terminal; set NO_COLOR=1 to turn it off.`;

/**
 * @typedef {Object} CliIo
 * @property {(s: string) => void} out
 * @property {(s: string) => void} err
 * @property {() => string} [stdin]
 * @property {boolean} [color]  ANSI colour in the text report (the bin sets it for a TTY without NO_COLOR)
 */

/**
 * @param {string} path
 * @returns {string}
 */
function readInput(path) {
  const st = statSync(path);
  if (!st.isFile()) throw new Error(`${path} is not a file`);
  if (st.size > MAX_INPUT_CHARS) throw new Error(`${path} is larger than ${MAX_INPUT_CHARS} bytes`);
  return readFileSync(path, 'utf8');
}

/**
 * @param {string} path
 */
function loadTopics(path) {
  const text = readInput(path);
  const trimmed = text.trim();
  const topics = trimmed.startsWith('[') || trimmed.startsWith('{') ? normalizeTopics((() => {
    const data = JSON.parse(trimmed);
    return Array.isArray(data) ? data : data.topics;
  })()) : parseTopicsText(text);
  if (!topics.length) throw new Error(`No topics found in ${path}`);
  return topics;
}

/**
 * @param {string | undefined} v
 * @param {string} name
 * @returns {number | undefined}
 */
function intOpt(v, name) {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new Error(`--${name} must be a non-negative number`);
  return n;
}

/**
 * Run the CLI. Returns the exit code.
 * @param {string[]} argv
 * @param {CliIo} io
 * @returns {number}
 */
export function runCli(argv, io) {
  /** @type {any} */
  let args;
  try {
    args = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        interviewer: { type: 'string', short: 'i' },
        template: { type: 'string', short: 't' },
        topics: { type: 'string' },
        format: { type: 'string', short: 'f' },
        out: { type: 'string', short: 'o' },
        'out-dir': { type: 'string' },
        'include-transcript': { type: 'boolean' },
        redact: { type: 'boolean' },
        names: { type: 'string' },
        title: { type: 'string' },
        segments: { type: 'string' },
        quietness: { type: 'string' },
        'planned-minutes': { type: 'string' },
        'reminder-minutes': { type: 'string' },
        'fail-under': { type: 'string' },
        'max-warnings': { type: 'string' },
        demo: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
      },
    });
  } catch (e) {
    io.err(`error: ${/** @type {Error} */ (e).message}\nRun with --help for usage.\n`);
    return 1;
  }
  const v = args.values;
  if (v.help) {
    io.out(HELP + '\n');
    return 0;
  }
  if (v.version) {
    io.out(VERSION + '\n');
    return 0;
  }
  try {
    const file = v.demo ? SAMPLE_PATH : args.positionals[0];
    if (!file) throw new Error('missing transcript file (or use --demo). Run with --help for usage.');
    const raw = file === '-' ? (io.stdin ? io.stdin() : readFileSync(0, 'utf8')) : readInput(file);
    if (raw.length > MAX_INPUT_CHARS) throw new Error('input too large');

    const format = v.format || 'text';
    if (!['text', 'json', 'md', 'html', 'svg', 'card'].includes(format)) throw new Error(`unknown --format ${format}`);
    const quietness = v.quietness || 'normal';
    if (!['quiet', 'normal', 'chatty'].includes(quietness)) throw new Error(`unknown --quietness ${quietness}`);
    const templateId = v.template || 'discovery';
    const template = getTemplate(templateId);
    if (!template && !v.topics) throw new Error(`unknown --template ${templateId} (use ${TEMPLATES.map((t) => t.id).join(', ')})`);
    const topics = v.topics ? loadTopics(v.topics) : /** @type {any} */ (template).topics;

    let turns = parseTranscript(raw, { interviewer: v.interviewer || (v.demo ? 'Priya' : undefined) });
    if (!turns.length) throw new Error('no speaker turns found. Expected lines like "Name: text" or a VTT/SRT/JSON transcript.');
    if (v.redact) turns = redactTurns(turns, { names: (v.names || '').split(',') });

    const planned = intOpt(v['planned-minutes'], 'planned-minutes');
    const reminder = intOpt(v['reminder-minutes'], 'reminder-minutes');
    const snap = analyzeTurns(turns, {
      topics,
      quietness,
      ...(planned !== undefined ? { plannedDurationSec: planned * 60 } : {}),
      ...(reminder !== undefined ? { coverageReminderSec: reminder * 60 } : {}),
    });
    const source = file === '-' ? 'stdin' : basename(file);
    const summary = buildSummary(snap, {
      title: v.title || (v.demo ? 'Demo: customer discovery interview' : `Interview: ${basename(source, extname(source))}`),
      source,
      segments: intOpt(v.segments, 'segments'),
    });
    const include = Boolean(v['include-transcript']);
    const color = Boolean(io.color);
    /** @type {Record<string, () => string>} */
    const render = {
      text: () => toText(summary),
      json: () => toJson(summary, { includeTranscript: include }),
      md: () => toMarkdown(summary, { includeTranscript: include }),
      html: () => toHtml(summary, { includeTranscript: include, fonts: loadFonts() }),
      svg: () => heatmapSvg(summary, { fonts: loadFonts() }) + '\n',
      card: () => shareCardSvg(summary, { fonts: loadFonts() }) + '\n',
    };

    if (v['out-dir']) {
      const dir = resolve(v['out-dir']);
      mkdirSync(dir, { recursive: true });
      const stem = v.demo ? 'demo' : basename(source, extname(source)).replace(/[^\w.-]+/g, '_');
      const files = {
        [`${stem}.report.html`]: render.html(),
        [`${stem}.report.md`]: render.md(),
        [`${stem}.report.json`]: render.json(),
        [`${stem}.heatmap.svg`]: render.svg(),
        [`${stem}.card.svg`]: render.card(),
      };
      for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
      io.out(toText(summary, { color }));
      io.out(`\nWrote ${Object.keys(files).length} files to ${v['out-dir']}\nBadge: ${badgeUrl(summary)}\n`);
    } else if (v.out) {
      writeFileSync(resolve(v.out), render[format]());
      io.out(`Wrote ${format} report to ${v.out} (score ${summary.score}/100)\n`);
    } else {
      io.out(format === 'text' ? toText(summary, { color }) : render[format]());
    }

    const failUnder = intOpt(v['fail-under'], 'fail-under');
    const maxWarnings = intOpt(v['max-warnings'], 'max-warnings');
    if (failUnder !== undefined && summary.score < failUnder) {
      io.err(`Score ${summary.score} is below --fail-under ${failUnder}\n`);
      return 2;
    }
    if (maxWarnings !== undefined && summary.detectionsTotal > maxWarnings) {
      io.err(`${summary.detectionsTotal} issues exceed --max-warnings ${maxWarnings}\n`);
      return 2;
    }
    return 0;
  } catch (e) {
    io.err(`error: ${/** @type {Error} */ (e).message}\n`);
    return 1;
  }
}

/** True when run as a program (directly or through an npm bin symlink), not when imported. */
function isMain() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
  }
}
if (isMain()) {
  const env = process.env;
  const code = runCli(process.argv.slice(2), {
    out: (s) => process.stdout.write(s),
    err: (s) => process.stderr.write(s),
    color: Boolean(process.stdout.isTTY) && !('NO_COLOR' in env && env.NO_COLOR !== '') && env.TERM !== 'dumb',
  });
  process.exitCode = code;
}
