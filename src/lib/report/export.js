// @ts-check
/**
 * Exporters: coverage heatmap SVG, share card SVG, self-contained HTML,
 * Markdown, JSON and plain text. All user-derived text is escaped; the HTML
 * carries a strict CSP and needs no JavaScript, fonts or network.
 */
import { escapeHtml as esc, formatClock, truncate } from '../util/text.js';
import { KIND_LABELS } from '../engine/rules.js';

/** @typedef {import('./summary.js').Summary} Summary */

export const REPORT_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:";
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

/**
 * Sequential colour for a heatmap cell (light indigo -> deep indigo).
 * @param {number} v
 * @param {number} max
 * @returns {string}
 */
export function heatColor(v, max) {
  if (!v || !max) return '#f1f5f9';
  const t = Math.min(1, Math.sqrt(v / max));
  const from = [199, 210, 254];
  const to = [55, 48, 163];
  const c = from.map((f, i) => Math.round(f + (to[i] - f) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

/**
 * Coverage heatmap (topics x time segments) as a standalone SVG.
 * @param {Summary} s
 * @returns {string}
 */
export function heatmapSvg(s) {
  const hm = s.heatmap;
  const labelW = 200;
  const cellW = Math.max(36, Math.min(64, Math.floor(560 / Math.max(1, hm.labels.length))));
  const cellH = 28;
  const top = 74;
  const width = labelW + hm.labels.length * cellW + 70;
  const height = top + hm.rows.length * cellH + 46;
  const parts = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="hm-title">`,
    `<title id="hm-title">Coverage heatmap: ${esc(s.coveragePct)}% of topics covered</title>`,
    `<rect width="100%" height="100%" fill="#ffffff"/>`,
    `<text x="16" y="26" font-family="${FONT}" font-size="16" font-weight="700" fill="#0f172a">Coverage heatmap</text>`,
    `<text x="16" y="44" font-family="${FONT}" font-size="12" fill="#475569">Keyword hits per topic per ${esc(hm.segmentSec / 60)}-minute segment · ${esc(s.coveragePct)}% covered</text>`,
  );
  hm.labels.forEach((l, i) => {
    parts.push(`<text x="${labelW + i * cellW + cellW / 2}" y="${top - 4}" text-anchor="middle" font-family="${FONT}" font-size="10" fill="#64748b">${esc(l)}</text>`);
  });
  hm.rows.forEach((r, ri) => {
    const y = top + ri * cellH;
    const name = truncate(r.label, 28);
    parts.push(`<text x="${labelW - 10}" y="${y + cellH / 2 + 4}" text-anchor="end" font-family="${FONT}" font-size="12" fill="${r.covered ? '#0f172a' : '#b91c1c'}">${esc(name)}${r.covered ? '' : ' (missed)'}</text>`);
    r.cells.forEach((v, ci) => {
      const x = labelW + ci * cellW;
      parts.push(`<rect x="${x + 1}" y="${y + 1}" width="${cellW - 2}" height="${cellH - 2}" rx="4" fill="${heatColor(v, hm.max)}"><title>${esc(r.label)} · ${esc(hm.labels[ci])}: ${esc(v)} hit${v === 1 ? '' : 's'}</title></rect>`);
      if (v) parts.push(`<text x="${x + cellW / 2}" y="${y + cellH / 2 + 4}" text-anchor="middle" font-family="${FONT}" font-size="11" fill="${v / (hm.max || 1) > 0.45 ? '#ffffff' : '#1e1b4b'}">${esc(v)}</text>`);
    });
    const total = r.cells.reduce((a, b) => a + b, 0);
    parts.push(`<text x="${labelW + hm.labels.length * cellW + 10}" y="${y + cellH / 2 + 4}" font-family="${FONT}" font-size="11" fill="#475569">${esc(total)}</text>`);
  });
  const ly = top + hm.rows.length * cellH + 22;
  parts.push(`<text x="16" y="${ly}" font-family="${FONT}" font-size="10" fill="#64748b">Darker = discussed more. Red rows were never covered. Generated locally by interview-copilot.</text>`);
  parts.push('</svg>');
  return parts.join('\n');
}

/**
 * Small shareable card (score, talk ratio, coverage). No fonts or images.
 * @param {Summary} s
 * @returns {string}
 */
export function shareCardSvg(s) {
  const color = s.score >= 85 ? '#15803d' : s.score >= 70 ? '#4338ca' : s.score >= 55 ? '#b45309' : '#b91c1c';
  const ratioColor = s.talkRatioPct <= 30 ? '#15803d' : s.talkRatioPct <= 45 ? '#b45309' : '#b91c1c';
  const stat = (/** @type {number} */ x, /** @type {string} */ value, /** @type {string} */ label, /** @type {string} */ fill) =>
    `<text x="${x}" y="150" font-family="${FONT}" font-size="30" font-weight="700" fill="${fill}">${esc(value)}</text><text x="${x}" y="172" font-family="${FONT}" font-size="13" fill="#475569">${esc(label)}</text>`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="220" viewBox="0 0 600 220" role="img" aria-labelledby="card-title">`,
    `<title id="card-title">Interview score ${esc(s.score)} of 100</title>`,
    `<rect width="600" height="220" rx="16" fill="#ffffff" stroke="#e2e8f0"/>`,
    `<rect width="8" height="220" rx="4" fill="${color}"/>`,
    `<text x="32" y="44" font-family="${FONT}" font-size="14" font-weight="600" fill="#4338ca">interview-copilot</text>`,
    `<text x="32" y="80" font-family="${FONT}" font-size="22" font-weight="700" fill="#0f172a">${esc(truncate(s.title, 44))}</text>`,
    `<text x="32" y="102" font-family="${FONT}" font-size="13" fill="#64748b">${esc(s.duration)} · ${esc(s.questions)} questions · ${esc(s.followUps.asked)} follow-ups asked</text>`,
    stat(32, `${s.score}`, `score · ${s.band}`, color),
    stat(192, `${s.talkRatioPct}%`, 'you talked', ratioColor),
    stat(330, `${s.coveragePct}%`, 'topics covered', '#0f172a'),
    stat(470, `${s.detectionsTotal}`, 'habits to fix', '#0f172a'),
    `<text x="32" y="202" font-family="${FONT}" font-size="11" fill="#94a3b8">Grades the interview, not the people in it.</text>`,
    '</svg>',
  ].join('\n');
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
 * Self-contained HTML report.
 * @param {Summary} s
 * @param {{ includeTranscript?: boolean }} [opts]
 * @returns {string}
 */
export function toHtml(s, opts = {}) {
  const rows = s.breakdown
    .map((b) => `<tr><td>${esc(b.label)}</td><td>${esc(b.rule)}</td><td class="num">${b.penalty ? '-' + esc(b.penalty) : '0'}</td></tr>`)
    .join('');
  const issues = s.issues.length
    ? s.issues
        .map((d) => `<li><span class="tag tag-${esc(d.kind)}">${esc(d.label)}</span> <span class="clock">${esc(d.clock)}</span> <q>${esc(d.quote)}</q><div class="tip">${esc(d.tip)}</div></li>`)
        .join('')
    : '<li>No issues detected. Nice work.</li>';
  const cov = s.coverage
    .map((c) => `<li class="${c.covered ? 'ok' : 'miss'}">${c.covered ? '&#10003;' : '&#10007;'} ${esc(c.label)}${c.firstAt !== null ? ` <span class="clock">first at ${esc(formatClock(c.firstAt))}</span>` : ''}</li>`)
    .join('');
  const transcript = opts.includeTranscript
    ? `<section><h2>Transcript</h2><ol class="transcript">${s.turns
        .map((t) => `<li class="${esc(t.role)}"><span class="clock">${esc(formatClock(t.start))}</span> <b>${esc(t.speaker)}</b>: ${esc(t.text)}</li>`)
        .join('')}</ol></section>`
    : '<p class="muted">Transcript not included in this export.</p>';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${REPORT_CSP}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${esc(s.title)}</title>
<style>
body{font-family:${FONT};color:#0f172a;max-width:920px;margin:32px auto;padding:0 20px;line-height:1.5}
h1{margin:0 0 4px;font-size:26px}h2{margin-top:32px;font-size:18px}
.muted{color:#64748b}.kpis{display:flex;gap:12px;flex-wrap:wrap;margin:20px 0}
.kpi{border:1px solid #e2e8f0;border-radius:12px;padding:12px 16px;min-width:130px}
.kpi b{display:block;font-size:26px}.kpi span{color:#475569;font-size:13px}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #e2e8f0;padding:6px 8px;text-align:left;font-size:14px}
.num{text-align:right}.tag{display:inline-block;border-radius:999px;padding:1px 8px;font-size:12px;background:#e0e7ff;color:#3730a3}
.tag-leading,.tag-pitch{background:#fee2e2;color:#991b1b}.tag-missed-follow-up{background:#fef3c7;color:#92400e}
.clock{color:#64748b;font-variant-numeric:tabular-nums;font-size:12px}.tip{color:#475569;font-size:13px;margin:2px 0 10px}
ul.issues{list-style:none;padding:0}ul.cov{columns:2;padding-left:18px}.ok{color:#166534}.miss{color:#b91c1c}
.heatmap{overflow-x:auto;border:1px solid #e2e8f0;border-radius:12px;padding:8px}
.transcript li{margin-bottom:6px}.transcript li.interviewer b{color:#4338ca}
footer{margin:40px 0;color:#94a3b8;font-size:12px}
</style>
</head>
<body>
<h1>${esc(s.title)}</h1>
<div class="muted">${esc(s.duration)} · ${esc(s.questions)} interviewer questions${s.source ? ' · ' + esc(s.source) : ''}${s.generatedAt ? ' · ' + esc(s.generatedAt) : ''}</div>
<div class="kpis">
<div class="kpi"><b>${esc(s.score)}</b><span>score · ${esc(s.band)}</span></div>
<div class="kpi"><b>${esc(s.talkRatioPct)}%</b><span>you talked (target &lt; 30%)</span></div>
<div class="kpi"><b>${esc(s.coveragePct)}%</b><span>topics covered</span></div>
<div class="kpi"><b>${esc(s.followUps.asked)}/${esc(s.followUps.asked + s.followUps.missed)}</b><span>signals followed up</span></div>
<div class="kpi"><b>${esc(s.nudgesShown)}</b><span>live nudges shown</span></div>
</div>
<p>${esc(countLine(s).join(' · '))}</p>
<h2>Coverage heatmap</h2>
<div class="heatmap">${heatmapSvg(s)}</div>
<ul class="cov">${cov}</ul>
<h2>Moments to revisit</h2>
<ul class="issues">${issues}</ul>
<h2>How the score was computed</h2>
<table><thead><tr><th>Dimension</th><th>Rule</th><th class="num">Penalty</th></tr></thead><tbody>${rows}</tbody></table>
${transcript}
<footer>Generated locally by interview-copilot. Rules are deterministic regex/word lists; the same transcript always gives the same score. This grades interviewing habits, not the people in the interview.</footer>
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

const SHADES = [' ', '·', '░', '▒', '▓', '█'];

/**
 * Plain-text report for the terminal.
 * @param {Summary} s
 * @returns {string}
 */
export function toText(s) {
  const L = [];
  L.push(`interview-copilot: ${s.title}${s.source ? ` (${s.source})` : ''}`);
  L.push(`Score ${s.score}/100 (${s.band}) · talk ratio ${s.talkRatioPct}% (target < 30%) · coverage ${s.coveragePct}% · ${s.duration}`);
  L.push(`Detected: ${countLine(s).join(' · ')}`);
  L.push(`Follow-ups: ${s.followUps.asked} asked, ${s.followUps.missed} missed · live nudges that would have been shown: ${s.nudgesShown}`);
  L.push('');
  L.push('Moments to revisit');
  if (!s.issues.length) L.push('  none');
  for (const d of s.issues) L.push(`  [${d.clock}] ${d.label.toUpperCase().padEnd(17)} "${truncate(d.quote, 90)}"\n             -> ${d.tip}`);
  L.push('');
  L.push(`Coverage heatmap (keyword hits per ${s.heatmap.segmentSec / 60}-min segment)`);
  const w = Math.max(...s.heatmap.rows.map((r) => r.label.length + 9), 10);
  L.push(`  ${''.padEnd(w)} ${s.heatmap.labels.map((l) => l.padStart(7)).join('')}`);
  for (const r of s.heatmap.rows) {
    const cells = r.cells.map((v) => {
      const shade = v ? SHADES[Math.max(1, Math.round((v / (s.heatmap.max || 1)) * 5))] : '.';
      return shade.repeat(3).padStart(7);
    });
    L.push(`  ${(r.label + (r.covered ? '' : ' (MISSED)')).padEnd(w)} ${cells.join('')}`);
  }
  L.push('');
  L.push('Score breakdown');
  for (const b of s.breakdown) if (b.penalty) L.push(`  -${String(b.penalty).padEnd(5)} ${b.label} (${b.rule})`);
  return L.join('\n') + '\n';
}
