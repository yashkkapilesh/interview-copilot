// @ts-check
/**
 * Small, dependency-free text helpers shared by the extension, the CLI and tests.
 * Everything here is pure and deterministic.
 */

/** Maximum transcript size we accept anywhere (bytes / characters). */
export const MAX_INPUT_CHARS = 5 * 1024 * 1024;

/**
 * Escape text for safe interpolation into HTML or SVG (element content and
 * double- or single-quoted attributes).
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Escape a string so it can be embedded literally inside a RegExp.
 * @param {string} s
 * @returns {string}
 */
export function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Count words (whitespace separated tokens containing a letter or digit).
 * @param {string} text
 * @returns {number}
 */
export function wordCount(text) {
  if (!text) return 0;
  let n = 0;
  for (const tok of text.split(/\s+/)) if (/[\p{L}\p{N}]/u.test(tok)) n++;
  return n;
}

/**
 * Split text into sentences, keeping terminal punctuation.
 * @param {string} text
 * @returns {string[]}
 */
export function splitSentences(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const parts = clean.match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) || [clean];
  return parts.map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s));
}

const INTERROGATIVE_START =
  /^(?:(?:so|and|but|okay|ok|right|um|uh|well|now|then|also)[,\s]+)*(?:who|what|when|where|why|which|how|do|does|did|is|are|was|were|can|could|would|will|have|has|had|should|shall|may|might|isn't|aren't|don't|doesn't|didn't|wouldn't|won't|haven't|tell me|walk me|talk me|help me understand)\b/i;

/**
 * Heuristic: is this sentence a question? Uses the question mark when present
 * and falls back to an interrogative opening (speech-to-text often drops "?").
 * @param {string} sentence
 * @returns {boolean}
 */
export function isQuestion(sentence) {
  const s = sentence.trim();
  if (!s) return false;
  if (/\?["')\]]*$/.test(s)) return true;
  if (/[.!]$/.test(s) && !/^(?:tell me|walk me|talk me|help me understand)\b/i.test(s)) return false;
  return INTERROGATIVE_START.test(s);
}

/**
 * Extract question-like sentences from an utterance.
 * @param {string} text
 * @returns {string[]}
 */
export function extractQuestions(text) {
  return splitSentences(text).filter(isQuestion);
}

/**
 * Format seconds as m:ss or h:mm:ss.
 * @param {number} sec
 * @returns {string}
 */
export function formatClock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
}

/**
 * Truncate text for display, on a word boundary when possible.
 * @param {string} text
 * @param {number} max
 * @returns {string}
 */
export function truncate(text, max) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut) + '…';
}

/**
 * Round to n decimals.
 * @param {number} x
 * @param {number} [n]
 */
export function round(x, n = 0) {
  const f = 10 ** n;
  return Math.round(x * f) / f;
}

/**
 * @param {number} x
 * @param {number} lo
 * @param {number} hi
 */
export function clamp(x, lo, hi) {
  return Math.min(hi, Math.max(lo, x));
}
