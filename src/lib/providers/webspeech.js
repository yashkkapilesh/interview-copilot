// @ts-check
/**
 * No-key mode: Chrome's Web Speech API on the microphone. Runs in the side
 * panel. Speaker labels come from the "Me / Them" toggle in the panel, because
 * the browser recogniser cannot tell voices apart.
 *
 * Privacy: Chrome may process Web Speech audio on Google's servers unless
 * on-device recognition is available; see the README privacy table.
 */

/**
 * @returns {any} the SpeechRecognition constructor, or null.
 */
export function getSpeechRecognition() {
  const g = /** @type {any} */ (globalThis);
  return g.SpeechRecognition || g.webkitSpeechRecognition || null;
}

export class WebSpeechTranscriber {
  /**
   * @param {{
   *   Recognition?: any, language?: string, onDevice?: boolean,
   *   getSpeaker: () => { role: 'interviewer' | 'participant', speaker: string },
   *   now?: () => number,
   *   onSegment: (s: { role: string, speaker: string, text: string, startMs: number, endMs: number }) => void,
   *   onError?: (msg: string) => void, onStatus?: (msg: string) => void,
   * }} cfg
   */
  constructor(cfg) {
    this.cfg = cfg;
    this.Recognition = cfg.Recognition || getSpeechRecognition();
    this.now = cfg.now || (() => Date.now());
    this.running = false;
    /** @type {any} */
    this.rec = null;
    this.segmentStart = 0;
  }

  async start() {
    if (!this.Recognition) throw new Error('This browser has no Web Speech API.');
    const rec = new this.Recognition();
    rec.continuous = true;
    rec.interimResults = false;
    rec.lang = this.cfg.language || 'en-US';
    if (this.cfg.onDevice && 'processLocally' in rec) rec.processLocally = true;
    rec.onspeechstart = () => {
      this.segmentStart = this.now();
    };
    rec.onresult = (/** @type {any} */ ev) => {
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i];
        if (!r.isFinal) continue;
        const text = String(r[0]?.transcript || '').trim();
        if (!text) continue;
        const endMs = this.now();
        const startMs = this.segmentStart && this.segmentStart < endMs ? this.segmentStart : endMs - 2000;
        this.segmentStart = endMs;
        const who = this.cfg.getSpeaker();
        this.cfg.onSegment({ role: who.role, speaker: who.speaker, text, startMs, endMs });
      }
    };
    rec.onerror = (/** @type {any} */ ev) => {
      const code = String(ev?.error || 'unknown');
      if (code === 'no-speech' || code === 'aborted') return;
      if (code === 'not-allowed') this.cfg.onError?.('Microphone permission denied. Grant it from the extension Settings page.');
      else this.cfg.onError?.(`Speech recognition error: ${code}`);
    };
    // Chrome stops continuous recognition after a while; restart while running.
    rec.onend = () => {
      if (this.running) {
        try {
          rec.start();
        } catch {
          /* already started */
        }
      }
    };
    this.rec = rec;
    this.running = true;
    rec.start();
    this.cfg.onStatus?.('Listening with browser speech recognition');
  }

  async stop() {
    this.running = false;
    try {
      this.rec?.stop();
    } catch {
      /* ignore */
    }
  }
}
