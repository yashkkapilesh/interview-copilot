// @ts-check
/**
 * Public library API (used by the CLI, the extension and anyone embedding the
 * engine). Pure ESM, zero dependencies, works in Node >= 20 and browsers.
 */
export { parseTranscript, detectFormat, parseTimestamp } from './transcript/parse.js';
export { InterviewEngine, analyzeTurns, classifyQuestion, detectSignals, isFollowUp, DEFAULT_ENGINE_OPTIONS } from './engine/engine.js';
export { QUESTION_RULES, TURN_RULES, PARTICIPANT_SIGNALS, FOLLOW_UP_MARKERS, KIND_LABELS } from './engine/rules.js';
export { TEMPLATES, getTemplate } from './engine/templates.js';
export { compileTopics, matchTopics, normalizeTopics, parseTopicsText, topicsToText } from './engine/coverage.js';
export { RateLimiter, QUIETNESS_PRESETS } from './engine/ratelimit.js';
export { buildSummary, computeScore, buildHeatmap, SCORING } from './report/summary.js';
export { toHtml, toMarkdown, toJson, toText, heatmapSvg, shareCardSvg, badgeUrl } from './report/export.js';
export { redactText, redactTurns } from './util/redact.js';
