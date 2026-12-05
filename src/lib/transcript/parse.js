// @ts-check
/**
 * Transcript parsing: plain "Speaker: text" (optionally timestamped), Otter-style
 * "Speaker  0:05" headers, WebVTT (Zoom / Teams / Meet exports), SRT and JSON.
 *
 * Output is a list of turns with a role (interviewer | participant) and start/end
 * times in seconds. Missing times are estimated from word counts (150 wpm) so the
 * result is always deterministic.
 */
import { MAX_INPUT_CHARS, wordCount } from '../util/text.js';

/** @typedef {'interviewer' | 'participant'} Role */
/**
 * @typedef {Object} Turn
 * @property {string} speaker  Display name of the speaker.
 * @property {Role} role
 * @property {string} text
 * @property {number} start    Seconds from the start of the interview.
 * @property {number} end      Seconds from the start of the interview.
 */
/**
 * @typedef {Object} RawTurn
 * @property {string} speaker
 * @property {string} text
 * @property {number | null} start
 * @property {number | null} [end]
 */

const WORDS_PER_SEC = 2.5;
const TS = String.raw`(?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?`;
const TS_LINE = new RegExp(`^\\s*[\\[(]?(${TS})[\\])]?\\s*$`);
const TS_PREFIX = new RegExp(`^\\s*[\\[(]?(${TS})[\\])]?\\s*[-–—]?\\s*`);
const SPEAKER_LINE = /^\s*([^:\n]{1,40}?)\s*:\s+(.*\S.*)$/;
const OTTER_HEADER = new RegExp(`^\\s*([^:\\n\\d][^:\\n]{0,39}?)\\s+(${TS})\\s*$`);
const CUE_TIME = new RegExp(`(${TS})\\s*-->\\s*(${TS})`);

/**
 * Parse "hh:mm:ss(.mmm)" / "mm:ss" into seconds.
 * @param {string} ts
 * @returns {number}
 */
export function parseTimestamp(ts) {
  const parts = ts.trim().replace(',', '.').split(':').map(Number);
  if (parts.some((p) => Number.isNaN(p))) return NaN;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

/**
 * @param {string} name
 * @returns {boolean}
 */
function plausibleSpeaker(name) {
  const n = name.trim();
  if (!n || n.length > 40) return false;
  if (n.split(/\s+/).length > 5) return false;
  if (/^(https?|note|nb|ps|re|fyi|todo|e\.g|i\.e)$/i.test(n)) return false;
  return /\p{L}/u.test(n);
}

/**
 * @param {string} text
 * @returns {RawTurn[]}
 */
function parsePlain(text) {
  /** @type {RawTurn[]} */
  const turns = [];
  /** @type {number | null} */
  let pendingTime = null;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const tsOnly = TS_LINE.exec(line);
    if (tsOnly) {
      pendingTime = parseTimestamp(tsOnly[1]);
      continue;
    }
    const otter = OTTER_HEADER.exec(line);
    if (otter && plausibleSpeaker(otter[1])) {
      turns.push({ speaker: otter[1].trim(), text: '', start: parseTimestamp(otter[2]) });
      pendingTime = null;
      continue;
    }
    let rest = line;
    /** @type {number | null} */
    let start = null;
    const pre = TS_PREFIX.exec(rest);
    if (pre) {
      start = parseTimestamp(pre[1]);
      rest = rest.slice(pre[0].length);
    }
    const sp = SPEAKER_LINE.exec(rest);
    if (sp && plausibleSpeaker(sp[1])) {
      let speaker = sp[1].trim();
      // "Name (00:01:02): text" or "Name [00:01]: text"
      const inner = new RegExp(`^(.*?)\\s*[\\[(](${TS})[\\])]$`).exec(speaker);
      if (inner && start === null) {
        speaker = inner[1].trim();
        start = parseTimestamp(inner[2]);
      }
      turns.push({ speaker, text: sp[2].trim(), start: start ?? pendingTime });
      pendingTime = null;
    } else if (turns.length) {
      const last = turns[turns.length - 1];
      last.text = last.text ? `${last.text} ${rest}` : rest;
    }
  }
  return turns.filter((t) => t.text.trim());
}

/**
 * Parse WebVTT or SRT cues.
 * @param {string} text
 * @returns {RawTurn[]}
 */
function parseCues(text) {
  /** @type {RawTurn[]} */
  const cues = [];
  const blocks = text.replace(/\r/g, '').split(/\n\s*\n/);
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    const idx = lines.findIndex((l) => CUE_TIME.test(l));
    if (idx < 0) continue;
    const m = /** @type {RegExpExecArray} */ (CUE_TIME.exec(lines[idx]));
    let body = lines.slice(idx + 1).join(' ');
    let speaker = '';
    const voice = /<v(?:\.[^\s>]+)?\s+([^>]+)>/.exec(body);
    if (voice) speaker = voice[1].trim();
    body = body.replace(/<[^>]*>/g, '').trim();
    if (!speaker) {
      const sp = SPEAKER_LINE.exec(body);
      if (sp && plausibleSpeaker(sp[1])) {
        speaker = sp[1].trim();
        body = sp[2].trim();
      }
    }
    if (!body) continue;
    cues.push({ speaker: speaker || 'Speaker', text: body, start: parseTimestamp(m[1]), end: parseTimestamp(m[2]) });
  }
  // Merge consecutive cues from the same speaker (captions are split mid-sentence).
  /** @type {RawTurn[]} */
  const merged = [];
  for (const c of cues) {
    const last = merged[merged.length - 1];
    if (last && last.speaker === c.speaker && c.start !== null && (last.end ?? 0) + 2 >= c.start) {
      last.text = `${last.text} ${c.text}`;
      last.end = c.end;
    } else {
      merged.push({ ...c });
    }
  }
  return merged;
}

/**
 * @param {unknown} v
 * @returns {number | null}
 */
function toSeconds(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim()) {
    const n = /^\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : parseTimestamp(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * @param {string} text
 * @returns {RawTurn[]}
 */
function parseJson(text) {
  /** @type {any} */
  const data = JSON.parse(text);
  const list = Array.isArray(data) ? data : Array.isArray(data?.turns) ? data.turns : Array.isArray(data?.transcript) ? data.transcript : null;
  if (!list) throw new Error('JSON transcript must be an array of turns or an object with a "turns" array.');
  /** @type {RawTurn[]} */
  const out = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const speaker = String(item.speaker ?? item.name ?? item.role ?? 'Speaker').slice(0, 60);
    const t = String(item.text ?? item.content ?? '').trim();
    if (!t) continue;
    out.push({ speaker, text: t, start: toSeconds(item.start ?? item.startTime ?? item.time), end: toSeconds(item.end ?? item.endTime) });
  }
  return out;
}

/**
 * Decide which speaker(s) are the interviewer.
 * @param {RawTurn[]} turns
 * @param {string | string[] | undefined} interviewer
 * @returns {Set<string>}
 */
export function detectInterviewers(turns, interviewer) {
  const speakers = [...new Set(turns.map((t) => t.speaker))];
  const wanted = (Array.isArray(interviewer) ? interviewer : String(interviewer || '').split(','))
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (wanted.length) {
    const hits = speakers.filter((s) => wanted.some((w) => s.toLowerCase().includes(w)));
    if (hits.length) return new Set(hits);
  }
  const named = speakers.filter((s) => /\b(interviewer|moderator|facilitator|researcher|host|pm|me|you|q)\b/i.test(s));
  if (named.length) return new Set(named);
  if (speakers.length <= 1) return new Set(speakers.slice(0, 1));
  // Most questions per turn wins; ties go to whoever spoke first.
  let best = speakers[0];
  let bestScore = -1;
  for (const s of speakers) {
    const own = turns.filter((t) => t.speaker === s);
    const q = own.reduce((n, t) => n + (t.text.match(/\?/g) || []).length, 0);
    const score = q / Math.max(1, own.length);
    if (score > bestScore) {
      best = s;
      bestScore = score;
    }
  }
  return new Set([best]);
}

/**
 * Parse a transcript in any supported format.
 * @param {string} input
 * @param {{ interviewer?: string | string[], format?: 'auto' | 'plain' | 'vtt' | 'srt' | 'json' }} [opts]
 * @returns {Turn[]}
 */
export function parseTranscript(input, opts = {}) {
  const text = String(input || '');
  if (text.length > MAX_INPUT_CHARS) throw new Error(`Transcript too large (max ${MAX_INPUT_CHARS} characters).`);
  const trimmed = text.replace(/^﻿/, '').trim();
  const format = opts.format && opts.format !== 'auto' ? opts.format : detectFormat(trimmed);
  /** @type {RawTurn[]} */
  let raw;
  if (format === 'json') raw = parseJson(trimmed);
  else if (format === 'vtt' || format === 'srt') raw = parseCues(trimmed);
  else raw = parsePlain(trimmed);
  if (!raw.length) return [];
  const interviewers = detectInterviewers(raw, opts.interviewer);
  return fillTimes(raw).map((t) => ({
    speaker: t.speaker,
    role: interviewers.has(t.speaker) ? 'interviewer' : 'participant',
    text: t.text.replace(/\s+/g, ' ').trim(),
    start: t.start,
    end: t.end,
  }));
}

/**
 * @param {string} text
 * @returns {'json' | 'vtt' | 'srt' | 'plain'}
 */
export function detectFormat(text) {
  if (/^[[{]/.test(text)) return 'json';
  if (/^WEBVTT/.test(text)) return 'vtt';
  if (/^\d+\s*\n\s*\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}\s*-->/.test(text)) return 'srt';
  return 'plain';
}

/**
 * Fill missing start/end times deterministically.
 * @param {RawTurn[]} raw
 * @returns {{ speaker: string, text: string, start: number, end: number }[]}
 */
function fillTimes(raw) {
  /** @type {{ speaker: string, text: string, start: number, end: number }[]} */
  const out = [];
  let clock = 0;
  for (let i = 0; i < raw.length; i++) {
    const r = raw[i];
    const dur = Math.max(1, wordCount(r.text) / WORDS_PER_SEC);
    const start = r.start !== null && Number.isFinite(r.start) ? Math.max(r.start, out.length ? out[out.length - 1].start : 0) : clock;
    out.push({ speaker: r.speaker, text: r.text, start, end: r.end != null && Number.isFinite(r.end) ? r.end : start + dur });
    clock = out[out.length - 1].end;
  }
  // Where the next turn has an explicit start, end the previous turn there.
  for (let i = 0; i < out.length - 1; i++) {
    if (raw[i].end == null && raw[i + 1].start !== null) out[i].end = Math.max(out[i].start, out[i + 1].start);
  }
  return out;
}
