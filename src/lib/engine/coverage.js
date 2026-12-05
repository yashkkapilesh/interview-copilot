// @ts-check
/**
 * Coverage checklist: user-defined topics with keywords/synonyms, matched with
 * light, deterministic stemming.
 */
import { escapeRegExp } from '../util/text.js';

/**
 * @typedef {Object} Topic
 * @property {string} id
 * @property {string} label
 * @property {string[]} keywords
 */

/**
 * @typedef {Object} CompiledTopic
 * @property {string} id
 * @property {string} label
 * @property {string[]} keywords
 * @property {RegExp} re   Global regex matching any keyword.
 */

/**
 * Turn one keyword/phrase into a regex source. Single words longer than four
 * letters are lightly stemmed so "price" also matches "pricing" and "priced".
 * @param {string} keyword
 * @returns {string}
 */
export function keywordToRegexSource(keyword) {
  const words = keyword.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  const last = words[words.length - 1];
  let stem = last;
  if (stem.length > 4) stem = stem.replace(/(?:ing|ed|es|e|s)$/, '');
  if (stem.length < 3) stem = last;
  // Head words of a phrase may inflect too ("signs off", "signed off"); short words stay exact.
  const head = words.slice(0, -1).map((w) => (w.length >= 3 ? `${escapeRegExp(w)}[\\p{L}']*` : escapeRegExp(w)));
  return `\\b${[...head, `${escapeRegExp(stem)}[\\p{L}'-]*`].join('[\\s-]+')}`;
}

/**
 * Make a stable id from a label.
 * @param {string} label
 * @returns {string}
 */
export function slugify(label) {
  return (
    String(label)
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'topic'
  );
}

/**
 * Validate and normalise topics (untrusted input from settings or a JSON file).
 * @param {unknown} topics
 * @returns {Topic[]}
 */
export function normalizeTopics(topics) {
  if (!Array.isArray(topics)) return [];
  /** @type {Topic[]} */
  const out = [];
  const seen = new Set();
  for (const t of topics.slice(0, 40)) {
    if (!t || typeof t !== 'object') continue;
    const label = String(/** @type {any} */ (t).label ?? /** @type {any} */ (t).name ?? '').trim().slice(0, 60);
    if (!label) continue;
    let id = slugify(String(/** @type {any} */ (t).id ?? label));
    while (seen.has(id)) id += '-2';
    seen.add(id);
    const rawKw = /** @type {any} */ (t).keywords;
    const kws = (Array.isArray(rawKw) ? rawKw : typeof rawKw === 'string' ? rawKw.split(',') : [])
      .map((k) => String(k).trim().slice(0, 60))
      .filter(Boolean)
      .slice(0, 40);
    out.push({ id, label, keywords: kws.length ? kws : [label] });
  }
  return out;
}

/**
 * Compile topics for matching.
 * @param {Topic[]} topics
 * @returns {CompiledTopic[]}
 */
export function compileTopics(topics) {
  return normalizeTopics(topics).map((t) => {
    const sources = t.keywords.map(keywordToRegexSource).filter(Boolean);
    return { ...t, re: new RegExp(sources.join('|') || '(?!)', 'giu') };
  });
}

/**
 * Count keyword hits per topic in a piece of text.
 * @param {CompiledTopic[]} compiled
 * @param {string} text
 * @returns {Map<string, number>}  topic id -> hits (only topics with hits)
 */
export function matchTopics(compiled, text) {
  /** @type {Map<string, number>} */
  const hits = new Map();
  for (const t of compiled) {
    t.re.lastIndex = 0;
    const n = (String(text).match(t.re) || []).length;
    if (n) hits.set(t.id, n);
  }
  return hits;
}

/**
 * Parse the simple "Label: keyword, keyword" text format used in the options page.
 * Lines starting with # are comments.
 * @param {string} text
 * @returns {Topic[]}
 */
export function parseTopicsText(text) {
  /** @type {{label: string, keywords: string[]}[]} */
  const raw = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const l = line.trim();
    if (!l || l.startsWith('#')) continue;
    const i = l.indexOf(':');
    const label = (i >= 0 ? l.slice(0, i) : l).trim();
    const kws = i >= 0 ? l.slice(i + 1).split(',').map((k) => k.trim()).filter(Boolean) : [];
    raw.push({ label, keywords: kws });
  }
  return normalizeTopics(raw);
}

/**
 * Inverse of parseTopicsText.
 * @param {Topic[]} topics
 * @returns {string}
 */
export function topicsToText(topics) {
  return normalizeTopics(topics)
    .map((t) => `${t.label}: ${t.keywords.join(', ')}`)
    .join('\n');
}
