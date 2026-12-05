import { enhanceHtml } from './presentation.js';
// @ts-check
/**
 * Exporters: coverage heatmap SVG, share card SVG, self-contained HTML,
 * Markdown, JSON and plain text. All user-derived text is escaped; the HTML
 * carries a strict CSP and needs no JavaScript or network. Fonts are embedded
 * as base64 data URIs only when the caller passes them in (the CLI and the
 * extension both do); otherwise a system font stack is used.
 */
import { escapeHtml as esc, formatClock, truncate } from '../util/text.js';
import { KIND_LABELS } from '../engine/rules.js';
import {
  COLORS, DARK, RAMP, RAMP_DARK, SANS, MONO, TOOL, REPO_URL, FAMILY,
  heatLevel, cellInk, legendSteps, fitLines, fitWidth, textWidth, finding, context, fontFaceCss, minutes,
} from './design.js';

/** @typedef {import('./summary.js').Summary} Summary */
/** @typedef {{ sans?: string, mono?: string }} Fonts */

export const REPORT_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:";
const FONT_ATTR = SANS.replace(/"/g, "'");

/**
 * Fill for a heatmap cell on the light ramp ("none" for zero hits).
 * @param {number} v
 * @param {number} max
 * @returns {string}
 */
export function heatColor(v, max) {
  const level = heatLevel(v, max);
  return level ? RAMP[level] : 'none';
}

/** Kinds of moment, grouped by what they mean for the interviewer. */
export const MOMENT_GROUPS = [
  { id: 'neutrality', title: 'Neutrality', note: 'Leading questions and pitching put your answer in their mouth.', kinds: ['leading', 'pitch'] },
  { id: 'follow-up', title: 'Follow-up depth', note: 'They said something worth digging into and the conversation moved on.', kinds: ['missed-follow-up'] },
  { id: 'past', title: 'Past, not future', note: 'People are poor at predicting what they would do. Ask what they did.', kinds: ['hypothetical'] },
  { id: 'craft', title: 'Question craft', note: 'One open question at a time gets longer, truer answers.', kinds: ['stacked', 'closed', 'monologue'] },
];

/**
 * Display model of the coverage heatmap, shared by every renderer.
 * @param {Summary} s
 */
export function heatmapModel(s) {
  const hm = s.heatmap;
  const segMin = hm.segmentSec / 60;
  const cols = hm.labels.map((_, i) => `${i * segMin}–${(i + 1) * segMin}`);
  const first = new Map(s.coverage.map((c) => [c.id, c.firstAt]));
  const rows = hm.rows.map((r) => ({
    id: r.id,
    label: r.label,
    covered: r.covered,
    firstAt: first.get(r.id) ?? null,
    total: r.cells.reduce((a, b) => a + b, 0),
    cells: r.cells.map((v) => ({ v, level: heatLevel(v, hm.max) })),
  }));
  const span = Math.max(1, cols.length * hm.segmentSec);
  const flags = s.issues.map((d) => ({ at: d.at, x: Math.min(1, Math.max(0, d.at / span)), kind: d.kind, label: d.label, clock: d.clock }));
  return {
    cols,
    segMin,
    rows,
    flags,
    max: hm.max,
    covered: rows.filter((r) => r.covered).length,
    legend: legendSteps(hm.max),
  };
}

/** @param {number} n @param {string} one @param {string} [many] */
function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many || one + 's'}`;
}

/**
 * Lockup line used in every SVG footer.
 * @param {number} x
 * @param {number} y
 * @param {number} size
 * @param {string} fill
 * @param {string} fill2
 */
function svgLockup(x, y, size, fill, fill2) {
  return `<text x="${x}" y="${y}" font-family="${FONT_ATTR}" font-size="${size}" fill="${fill2}"><tspan font-weight="700" fill="${fill}">${TOOL}</tspan><tspan dx="${size * 0.7}">${FAMILY}</tspan><tspan dx="${size * 0.7}">${REPO_URL}</tspan></text>`;
}

/**
 * Coverage heatmap (topics x time) as a standalone SVG.
 * @param {Summary} s
 * @param {{ fonts?: Fonts }} [opts]
 * @returns {string}
 */
export function heatmapSvg(s, opts = {}) {
  const m = heatmapModel(s);
  const W = 960;
  const M = 40;
  const labelW = 232;
  const totalW = 56;
  const gap = 4;
  const n = Math.max(1, m.cols.length);
  const gridW = W - M * 2 - labelW - totalW;
  const cellW = (gridW - gap * (n - 1)) / n;
  const cellH = 36;
  const gx = M + labelW;
  const head = fitLines(finding(s), { maxWidth: W - M * 2, sizes: [30, 26], maxLines: 1, weight: 800 });
  const top = 150;
  const rowsH = m.rows.length * (cellH + gap);
  const flagsY = top + rowsH + 8;
  const legendY = flagsY + 64;
  const talkY = legendY + 64;
  const H = talkY + 140;
  const f = (/** @type {number} */ x) => Math.round(x * 10) / 10;
  const P = [];
  P.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="hm-title hm-desc">`,
    `<title id="hm-title">${esc(finding(s))}</title>`,
    `<desc id="hm-desc">Coverage heatmap: ${m.covered} of ${m.rows.length} topics covered, keyword hits per ${esc(m.segMin)}-minute block.</desc>`,
  );
  const css = fontFaceCss(opts.fonts, { mono: false });
  if (css) P.push(`<defs><style>${css}</style></defs>`);
  P.push(
    `<rect width="${W}" height="${H}" fill="${COLORS.paper}"/>`,
    `<rect width="${W}" height="8" fill="${COLORS.indigo}"/>`,
    `<text x="${M}" y="64" font-family="${FONT_ATTR}" font-size="${head.size}" font-weight="800" letter-spacing="-0.4" fill="${COLORS.ink}">${esc(head.lines[0])}</text>`,
    `<text x="${M}" y="94" font-family="${FONT_ATTR}" font-size="15" fill="${COLORS.ink2}">${esc(`${m.covered} of ${m.rows.length} topics covered. Keyword hits per topic in ${m.segMin}-minute blocks of a ${minutes(s).replace(/ minutes?$/, '-minute')} interview.`)}</text>`,
  );
  const step = Math.max(1, Math.ceil((Math.max(...m.cols.map((c) => textWidth(c, 13))) + 10) / (cellW + gap)));
  m.cols.forEach((c, i) => {
    if (i % step) return;
    P.push(`<text x="${f(gx + i * (cellW + gap) + cellW / 2)}" y="${top - 12}" text-anchor="middle" font-family="${FONT_ATTR}" font-size="13" fill="${COLORS.ink2}" font-variant-numeric="tabular-nums">${esc(c)}</text>`);
  });
  P.push(`<text x="${M}" y="${top - 12}" font-family="${FONT_ATTR}" font-size="13" fill="${COLORS.ink2}">Topic</text>`);
  P.push(`<text x="${W - M}" y="${top - 12}" text-anchor="end" font-family="${FONT_ATTR}" font-size="13" fill="${COLORS.ink2}">Hits</text>`);
  P.push(`<text x="${f(gx + gridW)}" y="${top - 34}" text-anchor="end" font-family="${FONT_ATTR}" font-size="13" fill="${COLORS.ink2}">minutes</text>`);
  m.rows.forEach((r, ri) => {
    const y = top + ri * (cellH + gap);
    const cy = y + cellH / 2 + 5;
    const name = fitWidth(r.label, labelW - 16, 15, r.covered ? 400 : 600);
    P.push(`<text x="${M}" y="${cy}" font-family="${FONT_ATTR}" font-size="15" font-weight="${r.covered ? 400 : 600}" fill="${r.covered ? COLORS.ink : COLORS.red}">${esc(name)}</text>`);
    if (!r.covered) {
      P.push(`<rect x="${gx + 0.5}" y="${y + 0.5}" width="${f(gridW - 1)}" height="${cellH - 1}" rx="2" fill="none" stroke="${COLORS.red}" stroke-dasharray="4 4"/>`);
      P.push(`<text x="${gx + 14}" y="${cy}" font-family="${FONT_ATTR}" font-size="14" font-weight="600" fill="${COLORS.red}">Never came up</text>`);
    } else {
      r.cells.forEach((c, ci) => {
        const x = gx + ci * (cellW + gap);
        const tip = `<title>${esc(r.label)}, minutes ${esc(m.cols[ci])}: ${esc(plural(c.v, 'hit'))}</title>`;
        if (!c.level) P.push(`<rect x="${f(x + 0.5)}" y="${y + 0.5}" width="${f(cellW - 1)}" height="${cellH - 1}" rx="2" fill="none" stroke="${COLORS.rule}">${tip}</rect>`);
        else {
          P.push(`<rect x="${f(x)}" y="${y}" width="${f(cellW)}" height="${cellH}" rx="2" fill="${RAMP[c.level]}">${tip}</rect>`);
          if (cellW >= 22) P.push(`<text x="${f(x + cellW / 2)}" y="${cy}" text-anchor="middle" font-family="${FONT_ATTR}" font-size="13" font-weight="600" fill="${cellInk(c.level)}">${esc(c.v)}</text>`);
        }
      });
    }
    P.push(`<text x="${W - M}" y="${cy}" text-anchor="end" font-family="${FONT_ATTR}" font-size="15" fill="${COLORS.ink}" font-variant-numeric="tabular-nums">${esc(r.total)}</text>`);
  });
  // Flagged moments track.
  P.push(`<text x="${M}" y="${flagsY + 21}" font-family="${FONT_ATTR}" font-size="15" fill="${COLORS.ink}">Flagged moments</text>`);
  P.push(`<line x1="${gx}" y1="${flagsY + 32}" x2="${f(gx + gridW)}" y2="${flagsY + 32}" stroke="${COLORS.rule}"/>`);
  for (const fl of m.flags) {
    P.push(`<rect x="${f(gx + fl.x * gridW - 1)}" y="${flagsY + 6}" width="2" height="26" fill="${fl.kind === 'leading' || fl.kind === 'pitch' ? COLORS.red : COLORS.ink}"><title>${esc(fl.clock)} ${esc(fl.label)}</title></rect>`);
  }
  P.push(`<text x="${W - M}" y="${flagsY + 21}" text-anchor="end" font-family="${FONT_ATTR}" font-size="15" fill="${COLORS.ink}" font-variant-numeric="tabular-nums">${esc(m.flags.length)}</text>`);
  // Legend.
  let lx = M;
  P.push(`<text x="${lx}" y="${legendY + 15}" font-family="${FONT_ATTR}" font-size="13" fill="${COLORS.ink2}">Hits per block</text>`);
  lx += 108;
  P.push(`<rect x="${lx + 0.5}" y="${legendY + 0.5}" width="21" height="21" rx="2" fill="none" stroke="${COLORS.rule}"/><text x="${lx + 28}" y="${legendY + 15}" font-family="${FONT_ATTR}" font-size="13" fill="${COLORS.ink2}">0</text>`);
  lx += 52;
  for (const st of m.legend) {
    P.push(`<rect x="${lx}" y="${legendY}" width="22" height="22" rx="2" fill="${RAMP[st.level]}"/><text x="${lx + 28}" y="${legendY + 15}" font-family="${FONT_ATTR}" font-size="13" fill="${COLORS.ink2}">${esc(st.label)}</text>`);
    lx += 40 + st.label.length * 7;
  }
  lx += 16;
  P.push(`<rect x="${lx}" y="${legendY + 2}" width="2" height="18" fill="${COLORS.red}"/><text x="${lx + 10}" y="${legendY + 15}" font-family="${FONT_ATTR}" font-size="13" fill="${COLORS.ink2}">leading or pitching</text>`);
  lx += 150;
  P.push(`<rect x="${lx}" y="${legendY + 2}" width="2" height="18" fill="${COLORS.ink}"/><text x="${lx + 10}" y="${legendY + 15}" font-family="${FONT_ATTR}" font-size="13" fill="${COLORS.ink2}">other habits</text>`);
  P.push(talkBarSvg(s, M, talkY, W - M * 2));
  P.push(`<line x1="0" y1="${H - 44}" x2="${W}" y2="${H - 44}" stroke="${COLORS.rule}"/>`);
  P.push(svgLockup(M, H - 18, 13, COLORS.ink, COLORS.ink2));
  P.push('</svg>');
  return P.join('\n');
}

/**
 * Talk ratio as a horizontal split bar: you vs them, with the 30% target.
 * @param {Summary} s
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {{ size?: number }} [o]
 */
function talkBarSvg(s, x, y, w, o = {}) {
  const size = o.size || 15;
  const you = Math.max(0, Math.min(100, s.talkRatioPct));
  const yw = Math.round((w * you) / 100);
  const tx = x + Math.round(w * 0.3);
  const barY = y + size + 10;
  return [
    `<text x="${x}" y="${y + size}" font-family="${FONT_ATTR}" font-size="${size}" fill="${COLORS.ink}"><tspan font-weight="700">You ${esc(you)}%</tspan></text>`,
    `<text x="${x + w}" y="${y + size}" text-anchor="end" font-family="${FONT_ATTR}" font-size="${size}" fill="${COLORS.ink}">Them ${esc(100 - you)}%</text>`,
    `<rect x="${x}" y="${barY}" width="${w}" height="16" fill="${RAMP[1]}"/>`,
    `<rect x="${x}" y="${barY}" width="${yw}" height="16" fill="${COLORS.indigo}"/>`,
    `<rect x="${tx - 1}" y="${barY - 6}" width="2" height="28" fill="${COLORS.ink}"/>`,
    `<text x="${tx + 8}" y="${barY + 16 + size + 6}" font-family="${FONT_ATTR}" font-size="${Math.max(13, size - 2)}" fill="${COLORS.ink2}">Target: you under 30%</text>`,
  ].join('');
}

/**
 * 1200x630 share card: the finding and score on an indigo field, the coverage
 * heatmap and talk split on paper. Every string is escaped and fitted.
 * @param {Summary} s
 * @param {{ fonts?: Fonts }} [opts]
 * @returns {string}
 */
export function shareCardSvg(s, opts = {}) {
  const W = 1200;
  const H = 630;
  const M = 64;
  const FW = 660; // indigo field width
  const m = heatmapModel(s);
  const P = [];
  const head = fitLines(finding(s), { maxWidth: FW - M * 2, sizes: [64, 60, 56, 52, 48], maxLines: 2, weight: 800 });
  P.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="card-title">`,
    `<title id="card-title">${esc(finding(s))}. Interview score ${esc(s.score)} of 100.</title>`,
  );
  const css = fontFaceCss(opts.fonts, { mono: false });
  if (css) P.push(`<defs><style>${css}</style></defs>`);
  P.push(`<rect width="${W}" height="${H}" fill="${COLORS.paper}"/>`, `<rect width="${FW}" height="${H}" fill="${COLORS.indigo}"/>`);
  // Left: finding, hero score, lockup.
  const lh = Math.round(head.size * 1.05);
  head.lines.forEach((l, i) => {
    P.push(`<text x="${M}" y="${M + head.size * 0.8 + i * lh}" font-family="${FONT_ATTR}" font-size="${head.size}" font-weight="800" letter-spacing="${-head.size * 0.02}" fill="${COLORS.onIndigo}">${esc(l)}</text>`);
  });
  const heroY = 418;
  const score = String(s.score);
  P.push(`<text x="${M - 6}" y="${heroY}" font-family="${FONT_ATTR}" fill="${COLORS.onIndigo}"><tspan font-size="160" font-weight="900" letter-spacing="-4" font-variant-numeric="tabular-nums">${esc(score)}</tspan><tspan dx="12" font-size="32" font-weight="700" fill="${COLORS.onIndigo2}">/100</tspan></text>`);
  P.push(`<text x="${M}" y="${heroY + 40}" font-family="${FONT_ATTR}" font-size="22" fill="${COLORS.onIndigo2}">${esc(`Interview score, ${s.band.toLowerCase()}. ${minutes(s)}, ${plural(s.questions, 'question')}.`)}</text>`);
  P.push(
    `<text x="${M}" y="${H - M - 26}" font-family="${FONT_ATTR}" font-size="20" fill="${COLORS.onIndigo2}"><tspan font-weight="700" fill="${COLORS.onIndigo}">${TOOL}</tspan><tspan dx="14">${FAMILY}</tspan></text>`,
    `<text x="${M}" y="${H - M + 2}" font-family="${FONT_ATTR}" font-size="20" fill="${COLORS.onIndigo2}">${REPO_URL}</text>`,
  );
  // Right: heatmap.
  const RX = FW + 56;
  const RW = W - RX - 56;
  P.push(`<text x="${RX}" y="${M + 18}" font-family="${FONT_ATTR}" font-size="22" font-weight="700" fill="${COLORS.ink}">${esc(`${m.covered} of ${m.rows.length} topics covered`)}</text>`);
  P.push(`<text x="${RX}" y="${M + 46}" font-family="${FONT_ATTR}" font-size="16" fill="${COLORS.ink2}">${esc(`Keyword hits per ${m.segMin}-minute block`)}</text>`);
  const gridTop = M + 104;
  const talkH = 92;
  const maxRows = 12;
  const shown = m.rows.slice(0, m.rows.length > maxRows ? maxRows - 1 : maxRows);
  const extra = m.rows.length - shown.length;
  const availH = H - M - talkH - gridTop - (extra ? 28 : 0);
  const gap = 4;
  const rowH = Math.min(40, Math.floor(availH / Math.max(1, shown.length)) - gap);
  const fs = rowH >= 30 ? 16 : rowH >= 22 ? 14 : 13;
  const labelW = m.cols.length <= 4 ? 200 : 176;
  const n = Math.max(1, m.cols.length);
  const cellW = (RW - labelW - gap * (n - 1)) / n;
  const gx = RX + labelW;
  const f = (/** @type {number} */ x) => Math.round(x * 10) / 10;
  const every = Math.max(1, Math.ceil((Math.max(...m.cols.map((c) => textWidth(c, 14))) + 10) / (cellW + gap)));
  m.cols.forEach((c, i) => {
    if (i % every) return;
    P.push(`<text x="${f(gx + i * (cellW + gap) + cellW / 2)}" y="${gridTop - 10}" text-anchor="middle" font-family="${FONT_ATTR}" font-size="14" fill="${COLORS.ink2}">${esc(c)}</text>`);
  });
  P.push(`<text x="${RX}" y="${gridTop - 10}" font-family="${FONT_ATTR}" font-size="14" fill="${COLORS.ink2}">minutes</text>`);
  shown.forEach((r, ri) => {
    const y = gridTop + ri * (rowH + gap);
    const cy = y + rowH / 2 + fs * 0.35;
    const wt = r.covered ? 400 : 700;
    const lfs = [fs, fs - 1, fs - 2].find((z) => textWidth(r.label, z, wt) <= labelW - 14) || fs - 2;
    P.push(`<text x="${RX}" y="${f(cy)}" font-family="${FONT_ATTR}" font-size="${lfs}" font-weight="${wt}" fill="${r.covered ? COLORS.ink : COLORS.red}">${esc(fitWidth(r.label, labelW - 14, lfs, wt))}</text>`);
    if (!r.covered) {
      P.push(`<rect x="${gx + 0.5}" y="${y + 0.5}" width="${f(RW - labelW - 1)}" height="${rowH - 1}" rx="2" fill="none" stroke="${COLORS.red}" stroke-width="1.5" stroke-dasharray="5 4"/>`);
      P.push(`<text x="${gx + 12}" y="${f(cy)}" font-family="${FONT_ATTR}" font-size="${fs}" font-weight="700" fill="${COLORS.red}">Never came up</text>`);
      return;
    }
    r.cells.forEach((c, ci) => {
      const x = gx + ci * (cellW + gap);
      P.push(c.level
        ? `<rect x="${f(x)}" y="${y}" width="${f(cellW)}" height="${rowH}" rx="2" fill="${RAMP[c.level]}"/>`
        : `<rect x="${f(x + 0.5)}" y="${y + 0.5}" width="${f(cellW - 1)}" height="${rowH - 1}" rx="2" fill="none" stroke="${COLORS.rule}" stroke-width="1.5"/>`);
    });
  });
  if (extra) P.push(`<text x="${RX}" y="${gridTop + shown.length * (rowH + gap) + 18}" font-family="${FONT_ATTR}" font-size="14" fill="${COLORS.ink2}">${esc(`and ${plural(extra, 'more topic')}`)}</text>`);
  P.push(talkBarSvg(s, RX, H - M - talkH + 20, RW, { size: 16 }));
  P.push('</svg>');
  return P.join('\n');
}

/**
 * shields.io static badge URL for a README.
 * @param {Summary} s
 */
export function badgeUrl(s) {
  const color = s.score >= 85 ? 'brightgreen' : s.score >= 70 ? 'blue' : s.score >= 55 ? 'orange' : 'red';
  return `https://img.shields.io/badge/interview%20score-${s.score}%2F100-${color}`;
}

/**
 * @param {Summary} s
 * @returns {string[]}
 */
function countLine(s) {
  const kinds = ['leading', 'pitch', 'hypothetical', 'closed', 'stacked', 'monologue', 'missed-follow-up'];
  return kinds.map((k) => `${s.counts[k] || 0} ${(KIND_LABELS[k] || k).toLowerCase()}`);
}

/**
 * Key figures shown inline under every finding.
 * @param {Summary} s
 * @returns {{ value: string, label: string }[]}
 */
export function keyFigures(s) {
  const fuTotal = s.followUps.asked + s.followUps.missed;
  const m = heatmapModel(s);
  return [
    { value: String(s.score), label: `score out of 100, ${s.band.toLowerCase()}` },
    { value: `${m.covered}/${m.rows.length}`, label: 'topics covered' },
    { value: `${s.talkRatioPct}%`, label: 'of the talking was you' },
    { value: `${s.followUps.asked}/${fuTotal}`, label: 'signals followed up' },
    { value: String(s.detectionsTotal), label: s.detectionsTotal === 1 ? 'moment to revisit' : 'moments to revisit' },
  ];
}

/**
 * Coverage heatmap as an HTML table (used by the report; scales to phones).
 * @param {Summary} s
 */
function heatmapTable(s) {
  const m = heatmapModel(s);
  const n = m.cols.length;
  const head = `<tr><th scope="col" class="hm-topic">Topic</th>${m.cols.map((c) => `<th scope="col">${esc(c)}</th>`).join('')}<th scope="col" class="num">Hits</th></tr>`;
  const body = m.rows
    .map((r) => {
      const cells = r.covered
        ? r.cells.map((c, i) => `<td class="c l${c.level}" title="${esc(`${r.label}, minutes ${m.cols[i]}: ${plural(c.v, 'hit')}`)}">${c.v ? esc(c.v) : '<span class="sr">0</span>'}</td>`).join('')
        : `<td class="gap" colspan="${n}">Never came up</td>`;
      return `<tr class="${r.covered ? '' : 'miss'}"><th scope="row">${esc(r.label)}</th>${cells}<td class="num">${esc(r.total)}</td></tr>`;
    })
    .join('');
  const ticks = m.flags
    .map((fl) => `<rect x="${(fl.x * 1000 - 2).toFixed(1)}" y="0" width="4" height="28" class="${fl.kind === 'leading' || fl.kind === 'pitch' ? 'tk-red' : 'tk'}"><title>${esc(fl.clock)} ${esc(fl.label)}</title></rect>`)
    .join('');
  const flags = `<tr class="flags"><th scope="row">Flagged moments</th><td colspan="${n}"><svg viewBox="0 0 1000 28" preserveAspectRatio="none" role="img" aria-label="${esc(`${plural(m.flags.length, 'flagged moment')} across the interview`)}">${ticks}</svg></td><td class="num">${esc(m.flags.length)}</td></tr>`;
  const legend = `<div class="legend"><span>Hits per block</span><span class="sw l0"></span><span>0</span>${m.legend.map((st) => `<span class="sw l${st.level}"></span><span>${esc(st.label)}</span>`).join('')}<span class="lk tk-red"></span><span>leading or pitching</span><span class="lk tk"></span><span>other habits</span></div>`;
  return `<div class="scroll"><table class="hm" style="min-width:${130 + n * 38 + 48}px"><caption>${esc(`Keyword hits per topic in ${m.segMin}-minute blocks (minutes across the top)`)}</caption><thead>${head}</thead><tbody>${body}${flags}</tbody></table></div>${legend}`;
}

/** @param {Summary} s */
function talkBarHtml(s) {
  const you = Math.max(0, Math.min(100, s.talkRatioPct));
  return `<div class="talk"><div class="talk-head"><span><b>You ${esc(you)}%</b></span><span>Them ${esc(100 - you)}%</span></div><div class="talk-bar" role="img" aria-label="${esc(`You talked ${you}% of the time, they talked ${100 - you}%. Target: you under 30%.`)}"><span class="you" style="width:${you}%"></span><span class="target" style="left:30%"></span></div><div class="talk-note">Target: you under 30%</div></div>`;
}

/**
 * Self-contained HTML report.
 * @param {Summary} s
 * @param {{ includeTranscript?: boolean, fonts?: Fonts }} [opts]
 * @returns {string}
 */
function raw_toHtml(s, opts = {}) {
  const title = finding(s);
  const figures = keyFigures(s)
    .map((k) => `<div class="fig"><b>${esc(k.value)}</b><span>${esc(k.label)}</span></div>`)
    .join('');
  const groups = MOMENT_GROUPS.map((g) => ({ ...g, items: s.issues.filter((d) => g.kinds.includes(d.kind)) })).filter((g) => g.items.length);
  const moments = groups.length
    ? groups
        .map(
          (g) => `<section class="group"><h3>${esc(g.title)} <span class="count">${esc(g.items.length)}</span></h3><p class="note">${esc(g.note)}</p><ol class="moments">${g.items
            .map((d) => `<li><code class="clock">${esc(d.clock)}</code><div class="m-body"><span class="kind">${esc(d.label)}</span><q>${esc(d.quote)}</q><p class="fix">${esc(d.tip)}</p></div></li>`)
            .join('')}</ol></section>`,
        )
        .join('')
    : '<p class="empty">Nothing to revisit. No leading, pitching, hypothetical, stacked or closed questions were flagged, and every signal got a follow-up.</p>';
  const covRows = heatmapModel(s)
    .rows.map((r) => `<tr><td>${esc(r.label)}</td><td class="mono">${r.firstAt !== null ? esc(formatClock(r.firstAt)) : '<span class="dim">never</span>'}</td><td class="num">${esc(r.total)}</td><td>${r.covered ? 'Covered' : '<span class="miss-text">Never came up</span>'}</td></tr>`)
    .join('');
  const scoreRows = s.breakdown
    .map((b) => `<tr><td>${esc(b.label)}</td><td>${esc(b.rule)}</td><td class="num">${b.penalty ? '−' + esc(b.penalty) : '0'}</td></tr>`)
    .join('');
  const transcript = opts.includeTranscript
    ? `<section class="sec"><h2>Transcript</h2><ol class="transcript">${s.turns
        .map((t) => `<li class="${esc(t.role)}"><code class="clock">${esc(formatClock(t.start))}</code><div><b>${esc(t.speaker)}</b> ${esc(t.text)}</div></li>`)
        .join('')}</ol></section>`
    : '<p class="note">Transcript not included in this export.</p>';
  const meta = [s.source, s.generatedAt].filter(Boolean).join(', ');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${REPORT_CSP}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="light dark">
<title>${esc(title)}: ${esc(s.title)}</title>
<style>
${fontFaceCss(opts.fonts)}
:root{--paper:${COLORS.paper};--ink:${COLORS.ink};--ink2:${COLORS.ink2};--rule:${COLORS.rule};--indigo:${COLORS.indigo};--accent:${COLORS.indigo};--red:${COLORS.red};
--l1:${RAMP[1]};--l2:${RAMP[2]};--l3:${RAMP[3]};--l4:${RAMP[4]};--l5:${RAMP[5]};--t1:${COLORS.ink};--t2:${COLORS.ink};--t3:${COLORS.ink};--t4:#fff;--t5:#fff;color-scheme:light}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--paper:${DARK.paper};--ink:${DARK.ink};--ink2:${DARK.ink2};--rule:${DARK.rule};--accent:${DARK.accent};--red:${DARK.red};
--l1:${RAMP_DARK[1]};--l2:${RAMP_DARK[2]};--l3:${RAMP_DARK[3]};--l4:${RAMP_DARK[4]};--l5:${RAMP_DARK[5]};--t1:${DARK.ink};--t2:${DARK.ink};--t3:${DARK.ink};--t4:#111;--t5:#111;color-scheme:dark}}
:root[data-theme=dark]{--paper:${DARK.paper};--ink:${DARK.ink};--ink2:${DARK.ink2};--rule:${DARK.rule};--accent:${DARK.accent};--red:${DARK.red};
--l1:${RAMP_DARK[1]};--l2:${RAMP_DARK[2]};--l3:${RAMP_DARK[3]};--l4:${RAMP_DARK[4]};--l5:${RAMP_DARK[5]};--t1:${DARK.ink};--t2:${DARK.ink};--t3:${DARK.ink};--t4:#111;--t5:#111;color-scheme:dark}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--paper);color:var(--ink);font:400 16px/1.55 ${SANS};font-feature-settings:"tnum" 0}
.wrap{max-width:1120px;margin:0 auto;padding:0 max(5vw,16px)}
.wrap>*{min-width:0}
.band{background:var(--indigo);color:#fff}
.band .wrap{padding-top:40px;padding-bottom:32px}
.eyebrow{margin:0 0 16px;font-size:13px;color:${COLORS.onIndigo2}}
.eyebrow b{color:#fff;font-weight:700}
h1{margin:0;font-size:clamp(34px,5vw,52px);line-height:1.05;letter-spacing:-0.02em;font-weight:800;max-width:24ch;text-wrap:balance}
.lede{margin:12px 0 0;font-size:16px;max-width:70ch;color:${COLORS.onIndigo2}}
.figs{display:flex;flex-wrap:wrap;margin:24px 0 0;padding:0;gap:0}
.fig{min-width:0;padding:0 32px 0 0;margin:0 32px 8px 0;border-right:1px solid rgba(255,255,255,.28)}
.fig:last-child{border-right:0}
.fig b{display:block;font-size:40px;line-height:1;font-weight:800;letter-spacing:-0.02em;font-variant-numeric:tabular-nums}
.fig span{display:block;margin-top:8px;font-size:13px;color:${COLORS.onIndigo2}}
.picture{padding-top:32px}
h2{font-size:24px;line-height:1.2;font-weight:700;margin:0 0 8px;letter-spacing:-0.01em}
h3{font-size:16px;font-weight:700;margin:0}
.sub{margin:0 0 16px;color:var(--ink2);max-width:70ch}
.scroll{overflow-x:auto;-webkit-overflow-scrolling:touch}
table{border-collapse:collapse;width:100%}
.hm{border-collapse:separate;border-spacing:4px;margin:0 -4px;width:calc(100% + 8px);table-layout:fixed}
.hm caption{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.hm th{font-weight:400;font-size:13px;color:var(--ink2);text-align:center;padding:0 0 4px;font-variant-numeric:tabular-nums}
.hm th.hm-topic{text-align:left;width:28%}
.hm thead th.num{width:56px;text-align:right}
.hm tbody th{text-align:left;font-size:16px;color:var(--ink);padding:0 12px 0 0;overflow-wrap:anywhere;line-height:1.25}
.hm td{height:40px;text-align:center;font-size:13px;font-weight:600;font-variant-numeric:tabular-nums;border-radius:2px}
.hm td.num{text-align:right;font-weight:400;font-size:16px;color:var(--ink)}
.c.l0{box-shadow:inset 0 0 0 1px var(--rule)}
.l1{background:var(--l1);color:var(--t1)}.l2{background:var(--l2);color:var(--t2)}.l3{background:var(--l3);color:var(--t3)}.l4{background:var(--l4);color:var(--t4)}.l5{background:var(--l5);color:var(--t5)}
.miss th{color:var(--red);font-weight:700}
.hm td.gap{text-align:left;padding:0 14px;color:var(--red);font-weight:700;font-size:14px;outline:1.5px dashed var(--red);outline-offset:-2px}
.flags th{color:var(--ink2)}
.flags td{height:40px;border-radius:0}.flags td:not(.num){box-shadow:inset 0 -1px 0 var(--rule)}
.flags svg{display:block;width:100%;height:28px;margin-top:6px}
.tk{fill:var(--ink);background:var(--ink)}.tk-red{fill:var(--red);background:var(--red)}
.legend{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:16px 0 0;font-size:13px;color:var(--ink2)}
.legend .sw{width:20px;height:20px;border-radius:2px;display:inline-block}
.legend .sw.l0{box-shadow:inset 0 0 0 1px var(--rule)}
.legend .lk{width:3px;height:18px;display:inline-block;margin-left:12px}
.legend>span:first-child{margin-right:4px}
.talk{margin:32px 0 0;max-width:720px}
.talk-head{display:flex;justify-content:space-between;font-size:16px;margin-bottom:8px}
.talk-bar{position:relative;height:16px;background:var(--l1)}
.talk-bar .you{position:absolute;left:0;top:0;bottom:0;background:var(--indigo)}
.talk-bar .target{position:absolute;top:-6px;bottom:-6px;width:2px;margin-left:-1px;background:var(--ink)}
.talk-note{font-size:13px;color:var(--ink2);margin-top:10px;padding-left:30%}
.sec{padding-top:56px}
.group{padding:24px 0;border-top:1px solid var(--rule)}
.group:first-of-type{border-top:0;padding-top:8px}
.group .count{font-weight:400;color:var(--ink2);margin-left:4px;font-variant-numeric:tabular-nums}
.note{margin:4px 0 0;color:var(--ink2);font-size:13px;max-width:70ch}
.moments{list-style:none;margin:16px 0 0;padding:0}
.moments li{display:grid;grid-template-columns:64px minmax(0,1fr);gap:16px;padding:12px 0;border-top:1px solid var(--rule)}
.moments li:first-child{border-top:0}
code,.mono{font-family:${MONO};font-size:13px}
.clock{color:var(--ink2);padding-top:3px;font-variant-numeric:tabular-nums}
.kind{display:block;font-size:13px;font-weight:700;color:var(--accent)}
.moments q{display:block;max-width:70ch;quotes:"\\201C" "\\201D"}
.fix{margin:4px 0 0;color:var(--ink2);max-width:70ch}
.empty{max-width:70ch}
.data{font-size:16px}
.data th{font-size:13px;font-weight:400;color:var(--ink2);text-align:left;padding:8px 16px 8px 0;border-bottom:1px solid var(--rule)}
.data td{padding:12px 16px 12px 0;border-bottom:1px solid var(--rule);vertical-align:top}
.data .num,.data th.num{text-align:right;padding-right:24px;font-variant-numeric:tabular-nums}
.data .num:last-child{padding-right:0}
.dim{color:var(--ink2)}
.miss-text{color:var(--red);font-weight:700}
.cols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:48px}
.cols>*{min-width:0}
.transcript{list-style:none;margin:16px 0 0;padding:0}
.transcript li{display:grid;grid-template-columns:64px minmax(0,1fr);gap:16px;padding:8px 0;border-top:1px solid var(--rule);max-width:86ch}
.transcript li.interviewer b{color:var(--accent)}
footer{margin-top:72px;border-top:1px solid var(--rule)}
footer .wrap{padding-top:24px;padding-bottom:40px}
.lockup{margin:0;font-size:13px;color:var(--ink2);display:flex;flex-wrap:wrap;gap:4px 16px}
.lockup b{color:var(--ink)}
.privacy{margin:8px 0 0;font-size:13px;color:var(--ink2);max-width:70ch}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
@media (max-width:760px){.cols{grid-template-columns:minmax(0,1fr);gap:0}.figs{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:16px 24px}.fig{padding:12px 0 0;margin:0;border-right:0;border-top:1px solid rgba(255,255,255,.28)}.fig b{font-size:34px}.band .wrap{padding-top:32px;padding-bottom:28px}}
@media (max-width:480px){.hm th.hm-topic{width:34%}.hm thead th.num{width:40px}.hm tbody th{font-size:14px}.hm td{height:36px}.moments li,.transcript li{grid-template-columns:52px minmax(0,1fr);gap:12px}.talk-note{padding-left:0}}
</style>
</head>
<body>
<header class="band">
<div class="wrap">
<p class="eyebrow"><b>${esc(s.title)}</b>${meta ? ` <span>${esc(meta)}</span>` : ''}</p>
<h1>${esc(title)}</h1>
<p class="lede">${esc(context(s))}</p>
<div class="figs">${figures}</div>
</div>
</header>
<main>
<section class="wrap picture" aria-labelledby="hm-h">
<h2 id="hm-h">Coverage over time</h2>
<p class="sub">${esc(`Checklist topics down the side, minutes across the top. The stronger the colour, the more the topic came up in that ${heatmapModel(s).segMin}-minute block.`)}</p>
${heatmapTable(s)}
${talkBarHtml(s)}
</section>
<section class="wrap sec" aria-labelledby="mo-h">
<h2 id="mo-h">Moments to revisit</h2>
<p class="sub">${esc(countLine(s).join(', '))}. ${esc(plural(s.nudgesShown, 'nudge'))} would have been shown live.</p>
${moments}
</section>
<section class="wrap sec cols">
<div>
<h2>Topics</h2>
<div class="scroll"><table class="data"><thead><tr><th>Topic</th><th>First mentioned</th><th class="num">Hits</th><th>Status</th></tr></thead><tbody>${covRows}</tbody></table></div>
</div>
<div>
<h2>How the score was computed</h2>
<div class="scroll"><table class="data"><thead><tr><th>Dimension</th><th>Rule</th><th class="num">Penalty</th></tr></thead><tbody>${scoreRows}<tr><td><b>Score</b></td><td></td><td class="num"><b>${esc(s.score)}</b></td></tr></tbody></table></div>
</div>
</section>
<div class="wrap sec">${transcript}</div>
</main>
<footer>
<div class="wrap">
<p class="lockup"><b>${TOOL}</b><span>${FAMILY}</span><span>${REPO_URL}</span></p>
<p class="privacy">Generated locally. Nothing was uploaded. The rules are deterministic regex and word lists, so the same transcript always gives the same score. This grades interviewing habits, not the people in the interview.</p>
</div>
</footer>
</body>
</html>
`;
}

/**
 * @param {string} s
 */
function mdCell(s) {
  return String(s).replace(/\|/g, '\\|').replace(/\s+/g, ' ');
}

/**
 * Markdown report.
 * @param {Summary} s
 * @param {{ includeTranscript?: boolean }} [opts]
 * @returns {string}
 */
export function toMarkdown(s, opts = {}) {
  const L = [];
  L.push(`# ${s.title}`, '');
  L.push(`**Score ${s.score}/100 (${s.band})** · talk ratio ${s.talkRatioPct}% · coverage ${s.coveragePct}% · ${s.duration} · follow-ups ${s.followUps.asked}/${s.followUps.asked + s.followUps.missed}`, '');
  L.push(countLine(s).join(' · '), '');
  L.push('## Coverage heatmap', '');
  L.push(`| Topic | ${s.heatmap.labels.join(' | ')} | Total |`);
  L.push(`|---|${s.heatmap.labels.map(() => '---:').join('|')}|---:|`);
  for (const r of s.heatmap.rows) {
    L.push(`| ${mdCell(r.label)}${r.covered ? '' : ' (missed)'} | ${r.cells.join(' | ')} | ${r.cells.reduce((a, b) => a + b, 0)} |`);
  }
  L.push('', '## Moments to revisit', '');
  if (!s.issues.length) L.push('- No issues detected.');
  for (const d of s.issues) L.push(`- **${d.label}** \`${d.clock}\` "${mdCell(d.quote)}"  \n  ${mdCell(d.tip)}`);
  L.push('', '## Score breakdown', '', '| Dimension | Rule | Penalty |', '|---|---|---:|');
  for (const b of s.breakdown) L.push(`| ${b.label} | ${b.rule} | ${b.penalty ? '-' + b.penalty : 0} |`);
  if (opts.includeTranscript) {
    L.push('', '## Transcript', '');
    for (const t of s.turns) L.push(`- \`${formatClock(t.start)}\` **${mdCell(t.speaker)}**: ${mdCell(t.text)}`);
  }
  L.push('', `![interview score](${badgeUrl(s)})`, '', '_Generated locally by interview-copilot._', '');
  return L.join('\n');
}

/**
 * JSON export. The transcript is omitted unless requested.
 * @param {Summary} s
 * @param {{ includeTranscript?: boolean }} [opts]
 * @returns {string}
 */
export function toJson(s, opts = {}) {
  const { turns, ...rest } = s;
  const out = { tool: 'interview-copilot', schema: 1, ...rest, badge: badgeUrl(s), ...(opts.includeTranscript ? { turns } : {}) };
  return JSON.stringify(out, null, 2) + '\n';
}


const SHADES = ['░', '▒', '▓', '█'];

/**
 * Pad/cut a string to exactly `w` columns.
 * @param {string} t
 * @param {number} w
 */
function cell(t, w) {
  const s = String(t);
  return s.length > w ? s.slice(0, w - 1) + '…' : s.padEnd(w);
}

/**
 * Word-wrap to `w` columns, at most `max` lines (the last one cut with an ellipsis).
 * @param {string} text
 * @param {number} w
 * @param {number} max
 * @returns {string[]}
 */
export function wrapText(text, w, max) {
  const words = String(text).replace(/\s+/g, ' ').trim().split(' ');
  /** @type {string[]} */
  const lines = [];
  let cur = '';
  for (const word of words) {
    if (!cur) cur = word;
    else if (cur.length + 1 + word.length <= w) cur += ` ${word}`;
    else {
      lines.push(cur);
      cur = word;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length <= max) return lines.map((l) => truncate(l, w));
  const kept = lines.slice(0, max);
  kept[max - 1] = truncate(lines.slice(max - 1).join(' '), w);
  return kept;
}

/**
 * Plain-text report for the terminal. Fits 80 columns. Colour (ANSI) only when
 * asked for; the CLI turns it off for pipes and when NO_COLOR is set.
 * @param {Summary} s
 * @param {{ color?: boolean, width?: number }} [opts]
 * @returns {string}
 */
export function toText(s, opts = {}) {
  const W = opts.width || 80;
  const on = Boolean(opts.color);
  const sgr = (/** @type {string} */ code) => (/** @type {string} */ t) => (on ? `\x1b[${code}m${t}\x1b[0m` : t);
  const bold = sgr('1');
  const dim = sgr('2');
  const indigo = sgr('1;38;5;63');
  const ramp = sgr('38;5;63');
  const red = sgr('31');
  const m = heatmapModel(s);
  const fuTotal = s.followUps.asked + s.followUps.missed;
  const L = [];
  L.push(`${bold(TOOL)}  ${truncate(s.title, W - 30)}${s.source ? dim(`  ${truncate(s.source, 24)}`) : ''}`);
  L.push('');
  L.push(bold(truncate(finding(s), W)));
  L.push(`Score ${indigo(`${s.score}/100`)} ${s.band.toLowerCase()}`);
  const figs = [
    ['talked', `${s.talkRatioPct}%`, '(target < 30%)'],
    ['covered', `${m.covered}/${m.rows.length}`, 'topics'],
    ['follow-ups', `${s.followUps.asked}/${fuTotal}`, 'signals'],
    ['length', s.duration, `${s.questions} questions`],
  ];
  for (const [k, v, note] of figs) L.push(`  ${k.padEnd(12)}${v.padStart(6)}  ${dim(note)}`);
  L.push('');

  // Heatmap.
  const total = 6;
  const labelW = Math.min(26, Math.max(12, ...m.rows.map((r) => r.label.length + 1)));
  const n = m.cols.length;
  const cw = Math.max(3, Math.min(6, Math.floor((W - 2 - labelW - total) / Math.max(1, n))));
  L.push(`${bold('Coverage over time')}  ${dim(`keyword hits per ${m.segMin}-min block`)}`);
  L.push(`  ${''.padEnd(labelW)}${m.cols.map((c) => cell(c.replace('–', '-'), cw)).join('')}${'hits'.padStart(total)}`);
  for (const r of m.rows) {
    let cells;
    if (!r.covered) cells = red(cell('never came up', cw * n));
    else {
      cells = r.cells
        .map((c) => {
          if (!c.level) return dim(cell('·', cw));
          const lvl = Math.max(1, Math.min(4, Math.ceil((c.v / (m.max || 1)) * 4)));
          return ramp(SHADES[lvl - 1].repeat(cw - 1)) + ' ';
        })
        .join('');
    }
    const label = cell(r.label, labelW);
    L.push(`  ${r.covered ? label : red(label)}${cells}${String(r.total).padStart(total)}`);
  }
  L.push(`  ${dim(`· none  ${SHADES.join(' ')} fewer to more`)}`);
  L.push('');

  // Moments, grouped by meaning.
  L.push(`${bold('Moments to revisit')}  ${dim(`${s.issues.length} flagged, ${s.nudgesShown} would have been nudged live`)}`);
  if (!s.issues.length) L.push('  Nothing to revisit.');
  const textW = W - 9;
  for (const g of MOMENT_GROUPS) {
    const items = s.issues.filter((d) => g.kinds.includes(d.kind));
    if (!items.length) continue;
    L.push(`  ${g.title} (${items.length})`);
    for (const d of items) {
      const kind = d.label.toLowerCase();
      L.push(`  ${dim(d.clock)}  ${kind}: "${truncate(d.quote, Math.max(20, textW - kind.length - 4))}"`);
      for (const line of wrapText(d.tip, textW, 2)) L.push(`         ${dim(line)}`);
    }
  }
  L.push('');
  L.push(bold('Score breakdown'));
  const rows = s.breakdown.filter((b) => b.penalty);
  if (!rows.length) L.push('  No penalties.');
  for (const b of rows) L.push(`  ${`-${b.penalty}`.padStart(5)}  ${truncate(`${b.label} (${b.rule})`, W - 9)}`);
  L.push(`  ${String(s.score).padStart(5)}  ${bold('score')}`);
  return L.join('\n') + '\n';
}

export function toHtml(...args) { return enhanceHtml(raw_toHtml(...args)); }
