// @ts-check
/**
 * OpenAI Realtime transcription over WebSocket (experimental).
 *
 * Browsers cannot set an Authorization header on a WebSocket, so the key is
 * passed as a WebSocket sub-protocol, which is how OpenAI documents browser
 * use. The key never leaves your machine except to api.openai.com over TLS.
 * The event names follow the transcription-session API; if OpenAI changes the
 * protocol, use the chunked provider instead (it uses the stable REST API).
 */
import { bytesToBase64 } from './pcm.js';

export const OPENAI_REALTIME_URL = 'wss://api.openai.com/v1/realtime?intent=transcription';
export const OPENAI_REALTIME_SAMPLE_RATE = 24000;

/**
 * @param {string} apiKey
 * @returns {string[]}
 */
export function realtimeProtocols(apiKey) {
  return ['realtime', `openai-insecure-api-key.${apiKey}`, 'openai-beta.realtime-v1'];
}

/**
 * @param {{ model: string, language?: string }} p
 */
export function buildSessionUpdate(p) {
  return {
    type: 'transcription_session.update',
    session: {
      input_audio_format: 'pcm16',
      input_audio_transcription: { model: p.model, ...(p.language ? { language: p.language.slice(0, 2).toLowerCase() } : {}) },
      turn_detection: { type: 'server_vad', threshold: 0.5, prefix_padding_ms: 300, silence_duration_ms: 600 },
      input_audio_noise_reduction: { type: 'near_field' },
    },
  };
}

/**
 * Parse one server event.
 * @param {string} raw
 * @returns {{ type: 'final', itemId: string, text: string } | { type: 'speech_started', itemId: string } | { type: 'error', message: string } | null}
 */
export function parseRealtimeEvent(raw) {
  /** @type {any} */
  let ev;
  try {
    ev = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!ev || typeof ev.type !== 'string') return null;
  if (ev.type === 'conversation.item.input_audio_transcription.completed') {
    const text = String(ev.transcript || '').trim();
    return text ? { type: 'final', itemId: String(ev.item_id || ''), text } : null;
  }
  if (ev.type === 'input_audio_buffer.speech_started') return { type: 'speech_started', itemId: String(ev.item_id || '') };
  if (ev.type === 'error') return { type: 'error', message: String(ev.error?.message || 'Realtime error') };
  return null;
}

export class OpenAIRealtimeTranscriber {
  /**
   * @param {{
   *   apiKey: string, model: string, language?: string,
   *   role: 'interviewer' | 'participant', speaker: string,
   *   WebSocketImpl?: typeof WebSocket, now?: () => number,
   *   onSegment: (s: { role: string, speaker: string, text: string, startMs: number, endMs: number }) => void,
   *   onError?: (msg: string) => void, onStatus?: (msg: string) => void,
   * }} cfg
   */
  constructor(cfg) {
    if (!cfg.apiKey) throw new Error('OpenAI API key missing.');
    this.cfg = cfg;
    this.sampleRate = OPENAI_REALTIME_SAMPLE_RATE;
    this.WS = cfg.WebSocketImpl || globalThis.WebSocket;
    this.now = cfg.now || (() => Date.now());
    /** @type {WebSocket | null} */
    this.ws = null;
    /** @type {Map<string, number>} */
    this.itemStart = new Map();
  }

  start() {
    return new Promise((resolve, reject) => {
      const ws = new this.WS(OPENAI_REALTIME_URL, realtimeProtocols(this.cfg.apiKey));
      this.ws = ws;
      ws.onopen = () => {
        ws.send(JSON.stringify(buildSessionUpdate(this.cfg)));
        this.cfg.onStatus?.('OpenAI Realtime connected');
        resolve(undefined);
      };
      ws.onerror = () => {
        this.cfg.onError?.('OpenAI Realtime connection error. Check the key, or use the chunked provider.');
        reject(new Error('websocket error'));
      };
      ws.onclose = () => this.cfg.onStatus?.('OpenAI Realtime disconnected');
      ws.onmessage = (msg) => this._onMessage(String(msg.data));
    });
  }

  /** @param {string} raw */
  _onMessage(raw) {
    const ev = parseRealtimeEvent(raw);
    if (!ev) return;
    if (ev.type === 'speech_started') this.itemStart.set(ev.itemId, this.now());
    else if (ev.type === 'error') this.cfg.onError?.(ev.message);
    else if (ev.type === 'final') {
      const endMs = this.now();
      const startMs = this.itemStart.get(ev.itemId) ?? endMs - 3000;
      this.itemStart.delete(ev.itemId);
      this.cfg.onSegment({ role: this.cfg.role, speaker: this.cfg.speaker, text: ev.text, startMs, endMs });
    }
  }

  /** @param {Int16Array} pcm  mono PCM16 at 24 kHz */
  pushPcm(pcm) {
    if (!this.ws || this.ws.readyState !== 1 || !pcm.length) return;
    this.ws.send(JSON.stringify({ type: 'input_audio_buffer.append', audio: bytesToBase64(pcm) }));
  }

  async stop() {
    if (this.ws && this.ws.readyState <= 1) this.ws.close(1000, 'done');
    this.ws = null;
  }
}
