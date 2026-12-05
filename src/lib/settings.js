// @ts-check
/**
 * Extension settings: defaults, validation and mapping to engine options.
 * Pure module so it can be unit-tested in Node.
 */
import { getTemplate, TEMPLATES } from './engine/templates.js';
import { parseTopicsText } from './engine/coverage.js';
import { PROVIDERS } from './providers/registry.js';
import { clamp } from './util/text.js';

/**
 * @typedef {Object} Settings
 * @property {string} provider            One of PROVIDERS[].id.
 * @property {'session' | 'local'} keyStorage  Where API keys are kept.
 * @property {string} openaiModel         Model for chunked uploads to the transcription endpoint.
 * @property {string} openaiRealtimeModel Model for the realtime transcription session.
 * @property {string} deepgramModel
 * @property {string} language            BCP-47 / ISO-639-1 language hint.
 * @property {number} chunkSec            Chunk length for chunked uploads.
 * @property {boolean} captureMic         Also capture your microphone (labelled as you).
 * @property {string} template            Coverage template id.
 * @property {boolean} useCustomTopics
 * @property {string} customTopicsText    "Label: kw, kw" lines.
 * @property {'quiet' | 'normal' | 'chatty'} quietness
 * @property {number} coverageReminderMin
 * @property {number} plannedDurationMin
 * @property {number} talkRatioMaxPct
 * @property {number} demoSpeed
 * @property {boolean} webSpeechOnDevice  Ask Chrome for on-device recognition when supported.
 */

/** @type {Settings} */
export const DEFAULT_SETTINGS = {
  provider: 'demo',
  keyStorage: 'session',
  openaiModel: 'gpt-4o-mini-transcribe',
  openaiRealtimeModel: 'gpt-4o-mini-transcribe',
  deepgramModel: 'nova-3',
  language: 'en',
  chunkSec: 8,
  captureMic: true,
  template: 'discovery',
  useCustomTopics: false,
  customTopicsText: '',
  quietness: 'normal',
  coverageReminderMin: 10,
  plannedDurationMin: 30,
  talkRatioMaxPct: 45,
  demoSpeed: 20,
  webSpeechOnDevice: true,
};

/**
 * @param {unknown} v
 * @param {number} lo
 * @param {number} hi
 * @param {number} dflt
 */
function num(v, lo, hi, dflt) {
  const n = Number(v);
  return Number.isFinite(n) ? clamp(n, lo, hi) : dflt;
}

/**
 * @param {unknown} v
 * @param {string} dflt
 * @param {RegExp} [allowed]
 */
function str(v, dflt, allowed = /^[\w.:-]{1,64}$/) {
  return typeof v === 'string' && allowed.test(v) ? v : dflt;
}

/**
 * Validate untrusted settings (from storage) against the schema.
 * @param {unknown} raw
 * @returns {Settings}
 */
export function normalizeSettings(raw) {
  /** @type {Record<string, unknown>} */
  const r = raw && typeof raw === 'object' ? /** @type {any} */ (raw) : {};
  const d = DEFAULT_SETTINGS;
  const provider = PROVIDERS.some((p) => p.id === r.provider) ? String(r.provider) : d.provider;
  const template = TEMPLATES.some((t) => t.id === r.template) ? String(r.template) : d.template;
  const quiet = r.quietness === 'quiet' || r.quietness === 'chatty' || r.quietness === 'normal' ? r.quietness : d.quietness;
  return {
    provider,
    keyStorage: r.keyStorage === 'local' ? 'local' : 'session',
    openaiModel: str(r.openaiModel, d.openaiModel),
    openaiRealtimeModel: str(r.openaiRealtimeModel, d.openaiRealtimeModel),
    deepgramModel: str(r.deepgramModel, d.deepgramModel),
    language: str(r.language, d.language, /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/),
    chunkSec: num(r.chunkSec, 4, 30, d.chunkSec),
    captureMic: typeof r.captureMic === 'boolean' ? r.captureMic : d.captureMic,
    template,
    useCustomTopics: r.useCustomTopics === true,
    customTopicsText: typeof r.customTopicsText === 'string' ? r.customTopicsText.slice(0, 8000) : '',
    quietness: /** @type {Settings['quietness']} */ (quiet),
    coverageReminderMin: num(r.coverageReminderMin, 1, 120, d.coverageReminderMin),
    plannedDurationMin: num(r.plannedDurationMin, 0, 240, d.plannedDurationMin),
    talkRatioMaxPct: num(r.talkRatioMaxPct, 20, 90, d.talkRatioMaxPct),
    demoSpeed: num(r.demoSpeed, 1, 200, d.demoSpeed),
    webSpeechOnDevice: typeof r.webSpeechOnDevice === 'boolean' ? r.webSpeechOnDevice : d.webSpeechOnDevice,
  };
}

/**
 * Topics in effect for these settings.
 * @param {Settings} s
 * @returns {import('./engine/coverage.js').Topic[]}
 */
export function resolveTopics(s) {
  if (s.useCustomTopics) {
    const custom = parseTopicsText(s.customTopicsText);
    if (custom.length) return custom;
  }
  return (getTemplate(s.template) || TEMPLATES[0]).topics;
}

/**
 * Map settings to engine options.
 * @param {Settings} s
 * @returns {Partial<import('./engine/engine.js').EngineOptions>}
 */
export function engineOptionsFromSettings(s) {
  return {
    topics: resolveTopics(s),
    quietness: s.quietness,
    coverageReminderSec: s.coverageReminderMin * 60,
    plannedDurationSec: s.plannedDurationMin * 60,
    talkRatioMax: s.talkRatioMaxPct / 100,
  };
}

/**
 * Which meeting product is this tab? Used only for a hint in the UI.
 * @param {string | undefined} url
 * @returns {string | null}
 */
export function detectMeetingPlatform(url) {
  if (!url) return null;
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  const h = u.hostname;
  if (h === 'meet.google.com') return 'Google Meet';
  if (h === 'zoom.us' || h.endsWith('.zoom.us') || h === 'app.zoom.us') return 'Zoom';
  if (h === 'teams.microsoft.com' || h === 'teams.live.com' || h === 'teams.cloud.microsoft') return 'Microsoft Teams';
  return null;
}
