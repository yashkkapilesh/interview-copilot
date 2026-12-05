// @ts-check
/**
 * Shared visual language for every surface (HTML report, SVG heatmap, share
 * card, side panel, terminal): colour tokens, the 5-step indigo coverage ramp,
 * text fitting for SVG, the one-sentence finding, and the footer lockup.
 * Pure and deterministic; works in Node and in the extension.
 */
import { truncate } from '../util/text.js';

export const TOOL = 'interview-copilot';
export const REPO_URL = 'github.com/yashkkapilesh/interview-copilot';
export const FAMILY = 'Part of the PM tools family';

/** Colour tokens. Light is the default; dark mirrors it at night. */
export const COLORS = {
  paper: '#FFFFFF',
  ink: '#111111',
  ink2: '#555555',
  rule: '#E4E4E4',
  indigo: '#3D1FD6',
  indigoSoft: '#E3DEFB',
  red: '#D7261E',
  onIndigo: '#FFFFFF',
  onIndigo2: '#D9D2FF',
};

export const DARK = {
  paper: '#121212',
  ink: '#F2F2F2',
  ink2: '#ADADAD',
  rule: '#2E2E2E',
  indigo: '#3D1FD6',
  accent: '#9C8CFF',
  red: '#FF6B5E',
};

/** Coverage ramp: index 0 is "no hits" (drawn as an outline), 1..5 flat steps. */
export const RAMP = ['', '#E3DEFB', '#B9ADF5', '#8D78EC', '#6448E2', '#3D1FD6'];
/** Dark-mode ramp: more hits = brighter. */
export const RAMP_DARK = ['', '#2B2466', '#3E2F9E', '#5A43D6', '#8571F0', '#B7AAFF'];

export const SANS = '"Schibsted Grotesk", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
export const MONO = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

/**
 * Discrete heat level 0..5 for a cell value.
 * @param {number} v
 * @param {number} max
 * @returns {number}
 */
export function heatLevel(v, max) {
  if (!v || !max || v <= 0) return 0;
  return Math.max(1, Math.min(5, Math.ceil((v / max) * 5)));
}

/**
 * Text colour that reads on a light-ramp cell.
 * @param {number} level
 */
export function cellInk(level) {
  return level >= 4 ? '#FFFFFF' : COLORS.ink;
}

/**
 * The hit range each ramp step stands for, for the legend.
 * @param {number} max
 * @returns {{ level: number, label: string }[]}
 */
export function legendSteps(max) {
  if (!max) return [];
  /** @type {{ level: number, lo: number, hi: number }[]} */
  const steps = [];
  for (let v = 1; v <= max; v++) {
    const level = heatLevel(v, max);
    const last = steps[steps.length - 1];
    if (last && last.level === level) last.hi = v;
    else steps.push({ level, lo: v, hi: v });
  }
  return steps.map((s) => ({ level: s.level, label: s.lo === s.hi ? String(s.lo) : `${s.lo}–${s.hi}` }));
}

/**
 * Rough rendered width of a string in px for Schibsted Grotesk.
 * @param {string} text
 * @param {number} size
 * @param {number} [weight]
 */
export function textWidth(text, size, weight = 400) {
  const factor = weight >= 800 ? 0.56 : weight >= 600 ? 0.54 : 0.52;
  let w = 0;
  for (const ch of String(text)) {
    if (ch === ' ') w += 0.27;
    else if (/[il.,:;'|!1]/.test(ch)) w += factor * 0.55;
    else if (/[mwMW@%]/.test(ch)) w += factor * 1.45;
    else if (/[A-Z0-9]/.test(ch)) w += factor * 1.12;
    else w += factor;
  }
  return w * size * 1.05;
}

/**
 * Cut a string with an ellipsis so it fits a width.
 * @param {string} text
 * @param {number} maxWidth
 * @param {number} size
 * @param {number} [weight]
 */
export function fitWidth(text, maxWidth, size, weight = 400) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (textWidth(t, size, weight) <= maxWidth) return t;
  let n = t.length;
  while (n > 1 && textWidth(t.slice(0, n).trimEnd() + '…', size, weight) > maxWidth) n--;
  return t.slice(0, n).trimEnd() + '…';
}

/**
 * Wrap text into at most `maxLines` lines that fit `maxWidth`, trying each
 * font size from largest to smallest. If nothing fits at the smallest size the
 * last line is cut with an ellipsis.
 * @param {string} text
 * @param {{ maxWidth: number, sizes: number[], maxLines: number, weight?: number }} o
 * @returns {{ size: number, lines: string[], truncated: boolean }}
 */
export function fitLines(text, o) {
  const weight = o.weight ?? 800;
  const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  /** @param {number} size */
  const wrap = (size) => {
    /** @type {string[]} */
    const lines = [];
    let cur = '';
    for (const w of words) {
      const next = cur ? `${cur} ${w}` : w;
      if (textWidth(next, size, weight) <= o.maxWidth || !cur) cur = next;
      else {
        lines.push(cur);
        cur = w;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  };
  for (const size of o.sizes) {
    const lines = wrap(size);
    if (lines.length <= o.maxLines && lines.every((l) => textWidth(l, size, weight) <= o.maxWidth)) {
      return { size, lines, truncated: false };
    }
  }
  const size = o.sizes[o.sizes.length - 1];
  const lines = wrap(size);
  const kept = lines.slice(0, o.maxLines);
  const rest = lines.slice(o.maxLines - 1).join(' ');
  kept[kept.length - 1] = fitWidth(rest + (lines.length > o.maxLines ? ' …' : ''), o.maxWidth, size, weight);
  if (!kept[kept.length - 1].endsWith('…')) kept[kept.length - 1] = fitWidth(kept[kept.length - 1] + '…', o.maxWidth, size, weight);
  return { size, lines: kept.map((l, i) => (i < kept.length - 1 ? fitWidth(l, o.maxWidth, size, weight) : l)), truncated: true };
}

/**
 * @typedef {Object} FindingInput
 * @property {{ rows: { label: string, covered: boolean }[] }} heatmap
 * @property {number} talkRatioPct
 * @property {{ asked: number, missed: number }} followUps
 * @property {number} detectionsTotal
 * @property {string} duration
 * @property {number} [durationSec]
 * @property {number} questions
 */

/**
 * Human length, e.g. "19 minutes" (falls back to the clock string).
 * @param {FindingInput} s
 */
export function minutes(s) {
  if (typeof s.durationSec !== 'number') return s.duration;
  const m = Math.max(1, Math.round(s.durationSec / 60));
  return `${m} minute${m === 1 ? '' : 's'}`;
}

/**
 * The one-line finding that titles every surface. Deterministic.
 * @param {FindingInput} s
 * @returns {string}
 */
export function finding(s) {
  const rows = s.heatmap.rows;
  const missed = rows.filter((r) => !r.covered);
  const fuTotal = s.followUps.asked + s.followUps.missed;
  if (rows.length && missed.length === rows.length) return 'None of the checklist topics came up';
  if (missed.length === 1) return `${truncate(missed[0].label, 40)} never came up`;
  if (missed.length > 1) return `${missed.length} of ${rows.length} topics never came up`;
  if (s.talkRatioPct > 45) return `You did ${s.talkRatioPct}% of the talking`;
  if (fuTotal && s.followUps.missed > s.followUps.asked) {
    if (!s.followUps.asked) return fuTotal === 1 ? 'The one signal got no follow-up' : `No follow-up on any of ${fuTotal} signals`;
    return `${s.followUps.missed} of ${fuTotal} signals went unexplored`;
  }
  if (s.detectionsTotal === 0) return 'Every topic covered, nothing flagged';
  return rows.length ? `Every topic covered in ${minutes(s)}` : `${s.detectionsTotal} moments worth revisiting`;
}

/**
 * One plain sentence of context under the finding.
 * @param {FindingInput} s
 * @returns {string}
 */
export function context(s) {
  const fuTotal = s.followUps.asked + s.followUps.missed;
  const q = `${s.questions} question${s.questions === 1 ? '' : 's'}`;
  const fu = fuTotal
    ? `followed up on ${s.followUps.asked} of ${fuTotal} signals`
    : 'no follow-up signals came up';
  return `A ${minutes(s).replace(' minutes', '-minute').replace(' minute', '-minute')} interview with ${q}. You talked ${s.talkRatioPct}% of the time (aim for under 30%) and ${fu}.`;
}

/**
 * @font-face rules with embedded WOFF2 (base64). Empty when no fonts given.
 * @param {{ sans?: string, mono?: string } | undefined} fonts
 * @param {{ mono?: boolean }} [opts]
 */
export function fontFaceCss(fonts, opts = {}) {
  if (!fonts) return '';
  const b64 = /^[A-Za-z0-9+/=]+$/;
  const out = [];
  if (fonts.sans && !b64.test(fonts.sans)) throw new Error('fonts.sans must be base64');
  if (fonts.mono && !b64.test(fonts.mono)) throw new Error('fonts.mono must be base64');
  if (fonts.sans) out.push(`@font-face{font-family:"Schibsted Grotesk";src:url(data:font/woff2;base64,${fonts.sans}) format("woff2");font-weight:400 900;font-display:swap}`);
  if (opts.mono !== false && fonts.mono) out.push(`@font-face{font-family:"JetBrains Mono";src:url(data:font/woff2;base64,${fonts.mono}) format("woff2");font-weight:400 700;font-display:swap}`);
  return out.join('\n');
}
