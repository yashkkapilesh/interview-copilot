// @ts-check
/**
 * OpenAI transcription via chunked uploads to the REST endpoint. This is the
 * most robust live mode: each ~8 s clip is a standalone audio file, uploaded
 * in order, and the text comes back a few seconds later.
 *
 * Network access is injected (`fetchImpl`) so this is fully unit-testable.
 */

export const OPENAI_TRANSCRIBE_URL = 'https://api.openai.com/v1/audio/transcriptions';

/** Phrases speech models tend to "hear" in silence or music. */
const HALLUCINATIONS = [
  /^(?:thank you|thanks)(?: (?:so much|very much))?(?: for watching)?[.!]?$/i,
  /^(?:you|bye)[.!]?$/i,
  /^(?:\.\s*)+$/,
  /^\[?(?:music|silence|inaudible|blank_audio)\]?$/i,
  /^subtitles? by .*$/i,
];

/**
 * Clean up a transcription result; returns '' for likely hallucinations.
 * @param {string} text
 * @returns {string}
 */
export function cleanTranscriptText(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  return HALLUCINATIONS.some((re) => re.test(t)) ? '' : t;
}

/**
 * Build the multipart body for one clip.
 * @param {{ blob: Blob, model: string, language?: string, prompt?: string, filename?: string }} p
 * @returns {FormData}
 */
export function buildTranscriptionForm(p) {
  const form = new FormData();
  form.append('file', p.blob, p.filename || 'clip.webm');
  form.append('model', p.model);
  form.append('response_format', 'json');
  if (p.language) form.append('language', p.language.slice(0, 2).toLowerCase());
  if (p.prompt) form.append('prompt', p.prompt.slice(-400));
  return form;
}

/**
 * Human-readable error for an HTTP status.
 * @param {number} status
 * @returns {string}
 */
export function describeHttpError(status) {
  if (status === 401) return 'The API key was rejected (401). Check it in Settings.';
  if (status === 403) return 'The key is not allowed to use this model (403).';
  if (status === 429) return 'Rate limited or out of credit (429). Transcription paused for this clip.';
  if (status >= 500) return `The provider had a server error (${status}). Retrying with the next clip.`;
  return `Transcription request failed (${status}).`;
}

export class OpenAIChunkedTranscriber {
  /**
   * @param {{
   *   apiKey: string, model: string, language?: string,
   *   role: 'interviewer' | 'participant', speaker: string,
   *   fetchImpl?: typeof fetch, timeoutMs?: number,
   *   onSegment: (s: { role: string, speaker: string, text: string, startMs: number, endMs: number }) => void,
   *   onError?: (msg: string) => void,
   * }} cfg
   */
  constructor(cfg) {
    if (!cfg.apiKey) throw new Error('OpenAI API key missing.');
    this.cfg = cfg;
    this.fetch = cfg.fetchImpl || globalThis.fetch.bind(globalThis);
    /** @type {Promise<void>} */
    this.queue = Promise.resolve();
    this.lastText = '';
    this.stopped = false;
  }

  async start() {
    this.stopped = false;
  }

  /**
   * Queue one standalone audio clip for transcription (processed in order).
   * @param {Blob} blob
   * @param {number} startMs
   * @param {number} endMs
   * @returns {Promise<void>}
   */
  pushClip(blob, startMs, endMs) {
    this.queue = this.queue.then(() => this._send(blob, startMs, endMs)).catch(() => {});
    return this.queue;
  }

  /**
   * @param {Blob} blob
   * @param {number} startMs
   * @param {number} endMs
   */
  async _send(blob, startMs, endMs) {
    if (this.stopped || !blob || !blob.size) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.cfg.timeoutMs ?? 30000);
    try {
      const res = await this.fetch(OPENAI_TRANSCRIBE_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.cfg.apiKey}` },
        body: buildTranscriptionForm({ blob, model: this.cfg.model, language: this.cfg.language, prompt: this.lastText }),
        signal: ctrl.signal,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
      if (!res.ok) {
        this.cfg.onError?.(describeHttpError(res.status));
        return;
      }
      /** @type {any} */
      const data = await res.json();
      const text = cleanTranscriptText(data?.text);
      if (!text) return;
      this.lastText = text;
      this.cfg.onSegment({ role: this.cfg.role, speaker: this.cfg.speaker, text, startMs, endMs });
    } catch (err) {
      const e = /** @type {Error} */ (err);
      this.cfg.onError?.(e.name === 'AbortError' ? 'Transcription request timed out.' : `Network error: ${e.message}`);
    } finally {
      clearTimeout(timer);
    }
  }

  async stop() {
    await this.queue;
    this.stopped = true;
  }
}
