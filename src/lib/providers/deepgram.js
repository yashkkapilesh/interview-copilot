// @ts-check
/**
 * Deepgram live streaming transcription over WebSocket. The key is sent as the
 * "token" sub-protocol (Deepgram's documented browser auth).
 */

export const DEEPGRAM_SAMPLE_RATE = 16000;

/**
 * @param {{ model: string, language?: string, sampleRate?: number }} p
 * @returns {string}
 */
export function buildDeepgramUrl(p) {
  const q = new URLSearchParams({
    model: p.model,
    encoding: 'linear16',
    sample_rate: String(p.sampleRate || DEEPGRAM_SAMPLE_RATE),
    channels: '1',
    punctuate: 'true',
    smart_format: 'true',
    interim_results: 'false',
    endpointing: '300',
  });
  if (p.language) q.set('language', p.language);
  return `wss://api.deepgram.com/v1/listen?${q.toString()}`;
}

/**
 * @param {string} apiKey
 * @returns {string[]}
 */
export function deepgramProtocols(apiKey) {
  return ['token', apiKey];
}

/**
 * Parse one Deepgram message. Only final, non-empty results are returned.
 * @param {string} raw
 * @returns {{ type: 'final', text: string, start: number, end: number } | { type: 'error', message: string } | null}
 */
export function parseDeepgramMessage(raw) {
  /** @type {any} */
  let msg;
  try {
    msg = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!msg || typeof msg !== 'object') return null;
  if (msg.type === 'Error' || msg.err_code) return { type: 'error', message: String(msg.description || msg.err_msg || 'Deepgram error') };
  if (msg.type !== 'Results' || !msg.is_final) return null;
  const text = String(msg.channel?.alternatives?.[0]?.transcript || '').trim();
  if (!text) return null;
  const start = Number(msg.start) || 0;
  return { type: 'final', text, start, end: start + (Number(msg.duration) || 0) };
}

export class DeepgramTranscriber {
  /**
   * @param {{
   *   apiKey: string, model: string, language?: string,
   *   role: 'interviewer' | 'participant', speaker: string,
   *   WebSocketImpl?: typeof WebSocket, now?: () => number,
   *   setIntervalImpl?: typeof setInterval, clearIntervalImpl?: typeof clearInterval,
   *   onSegment: (s: { role: string, speaker: string, text: string, startMs: number, endMs: number }) => void,
   *   onError?: (msg: string) => void, onStatus?: (msg: string) => void,
   * }} cfg
   */
  constructor(cfg) {
    if (!cfg.apiKey) throw new Error('Deepgram API key missing.');
    this.cfg = cfg;
    this.sampleRate = DEEPGRAM_SAMPLE_RATE;
    this.WS = cfg.WebSocketImpl || globalThis.WebSocket;
    this.now = cfg.now || (() => Date.now());
    /** @type {WebSocket | null} */
    this.ws = null;
    this.openedAt = 0;
    /** @type {any} */
    this.keepAlive = null;
  }

  start() {
    return new Promise((resolve, reject) => {
      const ws = new this.WS(buildDeepgramUrl({ model: this.cfg.model, language: this.cfg.language }), deepgramProtocols(this.cfg.apiKey));
      ws.binaryType = 'arraybuffer';
      this.ws = ws;
      ws.onopen = () => {
        this.openedAt = this.now();
        const si = this.cfg.setIntervalImpl || setInterval;
        this.keepAlive = si(() => {
          if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'KeepAlive' }));
        }, 8000);
        this.cfg.onStatus?.('Deepgram connected');
        resolve(undefined);
      };
      ws.onerror = () => {
        this.cfg.onError?.('Deepgram connection error. Check the key and model.');
        reject(new Error('websocket error'));
      };
      ws.onclose = () => this.cfg.onStatus?.('Deepgram disconnected');
      ws.onmessage = (m) => {
        const ev = parseDeepgramMessage(typeof m.data === 'string' ? m.data : '');
        if (!ev) return;
        if (ev.type === 'error') this.cfg.onError?.(ev.message);
        else
          this.cfg.onSegment({
            role: this.cfg.role,
            speaker: this.cfg.speaker,
            text: ev.text,
            startMs: this.openedAt + ev.start * 1000,
            endMs: this.openedAt + ev.end * 1000,
          });
      };
    });
  }

  /** @param {Int16Array} pcm  mono PCM16 at 16 kHz */
  pushPcm(pcm) {
    if (!this.ws || this.ws.readyState !== 1 || !pcm.length) return;
    this.ws.send(/** @type {ArrayBuffer} */ (pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength)));
  }

  async stop() {
    (this.cfg.clearIntervalImpl || clearInterval)(this.keepAlive);
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify({ type: 'CloseStream' }));
    if (this.ws && this.ws.readyState <= 1) this.ws.close(1000, 'done');
    this.ws = null;
  }
}
