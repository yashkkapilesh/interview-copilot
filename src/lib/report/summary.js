// @ts-check
/**
 * Post-call summary: score, counts, missed follow-ups and the coverage heatmap
 * matrix. Pure functions over an engine snapshot.
 */
import { KIND_LABELS } from '../engine/rules.js';
import { clamp, formatClock, round } from '../util/text.js';

/** @typedef {ReturnType<import('../engine/engine.js').InterviewEngine['snapshot']>} Snapshot */
/** @typedef {import('../engine/engine.js').Detection} Detection */

/**
 * Scoring rubric. Each row: a penalty per occurrence and a cap. Documented in
 * the README; change both together.
 */
export const SCORING = [
  { id: 'talk-ratio', label: 'Listening (talk ratio)', rule: '-1 per percentage point above 30%', cap: 25 },
  { id: 'leading', label: 'Neutrality: leading questions', rule: '-6 each', perItem: 6, cap: 24 },
  { id: 'pitch', label: 'Neutrality: pitching', rule: '-6 each', perItem: 6, cap: 18 },
  { id: 'hypothetical', label: 'Past focus: hypotheticals', rule: '-3 each', perItem: 3, cap: 12 },
  { id: 'stacked', label: 'Craft: stacked questions', rule: '-2 each', perItem: 2, cap: 8 },
  { id: 'closed', label: 'Craft: closed questions', rule: '-1 each beyond the first 3', perItem: 1, cap: 8 },
  { id: 'monologue', label: 'Craft: long interviewer turns', rule: '-2 each', perItem: 2, cap: 6 },
  { id: 'missed-follow-up', label: 'Follow-up depth: missed follow-ups', rule: '-4 each', perItem: 4, cap: 16 },
  { id: 'coverage', label: 'Coverage: uncovered topics', rule: '-15 x share of topics not covered', cap: 15 },
];

/**
 * @param {number} score
 * @returns {string}
 */
export function scoreBand(score) {
  if (score >= 85) return 'Strong';
  if (score >= 70) return 'Solid';
  if (score >= 55) return 'Mixed';
  return 'Needs work';
}

/**
 * Count detections by kind.
 * @param {Detection[]} detections
 * @returns {Record<string, number>}
 */
export function countByKind(detections) {
  /** @type {Record<string, number>} */
  const counts = {};
  for (const k of Object.keys(KIND_LABELS)) counts[k] = 0;
  for (const d of detections) counts[d.kind] = (counts[d.kind] || 0) + 1;
  return counts;
}

/**
 * Deterministic 0-100 interview score.
 * @param {Snapshot} snap
 * @returns {{ score: number, band: string, breakdown: { id: string, label: string, rule: string, penalty: number, cap: number }[] }}
 */
export function computeScore(snap) {
  const counts = countByKind(snap.detections);
  const breakdown = SCORING.map((row) => {
    let penalty = 0;
    if (row.id === 'talk-ratio') penalty = Math.max(0, Math.round(snap.talkRatio * 100) - 30);
    else if (row.id === 'coverage') penalty = snap.coverage.length ? round(15 * (1 - snap.coveragePct), 1) : 0;
    else if (row.id === 'closed') penalty = Math.max(0, counts.closed - 3) * (row.perItem || 1);
    else penalty = (counts[row.id] || 0) * (row.perItem || 0);
    return { id: row.id, label: row.label, rule: row.rule, penalty: Math.min(row.cap, penalty), cap: row.cap };
  });
  const score = Math.round(clamp(100 - breakdown.reduce((n, b) => n + b.penalty, 0), 0, 100));
  return { score, band: scoreBand(score), breakdown };
}

/**
 * Build the topics x time-segments heatmap matrix.
 * @param {Snapshot} snap
 * @param {{ segments?: number }} [opts]
 * @returns {{ segmentSec: number, labels: string[], rows: { id: string, label: string, covered: boolean, cells: number[] }[], max: number }}
 */
export function buildHeatmap(snap, opts = {}) {
  const duration = Math.max(60, snap.elapsedSec);
  const n = clamp(Math.round(opts.segments || 6), 1, 24);
  // Round segment length up to whole minutes for readable labels.
  const segmentSec = Math.max(60, Math.ceil(duration / n / 60) * 60);
  const count = Math.max(1, Math.ceil(duration / segmentSec));
  const labels = Array.from({ length: count }, (_, i) => `${(i * segmentSec) / 60}-${((i + 1) * segmentSec) / 60}m`);
  let max = 0;
  const rows = snap.coverage.map((c) => {
    const cells = new Array(count).fill(0);
    for (const h of snap.coverageHits) {
      if (h.topicId !== c.id) continue;
      const i = clamp(Math.floor(h.at / segmentSec), 0, count - 1);
      cells[i] += h.count;
      max = Math.max(max, cells[i]);
    }
    return { id: c.id, label: c.label, covered: c.covered, cells };
  });
  return { segmentSec, labels, rows, max };
}

/**
 * Full post-call summary.
 * @param {Snapshot} snap
 * @param {{ title?: string, source?: string, segments?: number, generatedAt?: string }} [meta]
 */
export function buildSummary(snap, meta = {}) {
  const { score, band, breakdown } = computeScore(snap);
  const counts = countByKind(snap.detections);
  const questionKinds = ['leading', 'pitch', 'hypothetical', 'closed', 'stacked', 'monologue', 'missed-follow-up'];
  const issues = snap.detections
    .filter((d) => questionKinds.includes(d.kind))
    .sort((a, b) => a.at - b.at || a.id - b.id)
    .map((d) => ({ ...d, label: KIND_LABELS[d.kind] || d.kind, clock: formatClock(d.at) }));
  return {
    title: meta.title || 'Interview summary',
    source: meta.source || '',
    generatedAt: meta.generatedAt || '',
    durationSec: snap.elapsedSec,
    duration: formatClock(snap.elapsedSec),
    score,
    band,
    breakdown,
    talkRatio: snap.talkRatio,
    talkRatioPct: Math.round(snap.talkRatio * 100),
    words: snap.words,
    questions: snap.questions,
    counts,
    nudgesShown: snap.nudges.length,
    detectionsTotal: issues.length,
    followUps: snap.followUps,
    coverage: snap.coverage,
    coveragePct: Math.round(snap.coveragePct * 100),
    heatmap: buildHeatmap(snap, { segments: meta.segments }),
    issues,
    nudges: snap.nudges.map((d) => ({ ...d, label: KIND_LABELS[d.kind] || d.kind, clock: formatClock(d.at) })),
    turns: snap.turns,
  };
}

/** @typedef {ReturnType<typeof buildSummary>} Summary */
