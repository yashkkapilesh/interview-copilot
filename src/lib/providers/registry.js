// @ts-check
/**
 * Transcription provider registry: metadata only (no network code), so the UI,
 * the docs, the manifest test and the privacy notice all read from one place.
 *
 * Provider interface (implemented by the classes in this folder):
 *
 *   const t = new SomeTranscriber({ ...config, role, speaker, onSegment, onError, onStatus });
 *   await t.start();            // open sockets / begin
 *   t.pushPcm(int16Samples);    // streaming providers (PCM16 mono at t.sampleRate)
 *   await t.pushClip(blob, startMs, endMs); // chunked providers (one audio file per call)
 *   await t.stop();
 *
 *   onSegment({ role, speaker, text, startMs, endMs })  // finalised text, epoch ms
 *
 * One transcriber instance is created per audio source: the meeting tab is
 * labelled "participant" and your microphone "interviewer". That is how talk
 * ratio works without speaker diarisation.
 */

/**
 * @typedef {Object} ProviderInfo
 * @property {string} id
 * @property {string} label
 * @property {false | 'openai' | 'deepgram'} key   Which API key it needs.
 * @property {'none' | 'mic' | 'tab+mic'} audio    Audio it listens to.
 * @property {'panel' | 'offscreen'} runsIn
 * @property {'none' | 'pcm' | 'clip'} input
 * @property {string[]} hosts                      optional_host_permissions it needs.
 * @property {string} sends                        Plain-language privacy statement.
 */

/** @type {ProviderInfo[]} */
export const PROVIDERS = [
  {
    id: 'demo',
    label: 'Demo: replay a bundled sample interview',
    key: false,
    audio: 'none',
    runsIn: 'panel',
    input: 'none',
    hosts: [],
    sends: 'Nothing. A bundled sample transcript is replayed locally.',
  },
  {
    id: 'paste',
    label: 'Paste / import a transcript',
    key: false,
    audio: 'none',
    runsIn: 'panel',
    input: 'none',
    hosts: [],
    sends: 'Nothing. The text you paste or import is analysed inside the extension.',
  },
  {
    id: 'webspeech',
    label: 'No-key mode: browser speech recognition (microphone)',
    key: false,
    audio: 'mic',
    runsIn: 'panel',
    input: 'none',
    hosts: [],
    sends:
      "Microphone audio goes to Chrome's built-in Web Speech recognition. On-device recognition is requested when your Chrome supports it; otherwise Chrome may send the audio to Google's speech service. No tab audio is captured and no key is used.",
  },
  {
    id: 'openai-chunked',
    label: 'OpenAI transcription: chunked upload (recommended)',
    key: 'openai',
    audio: 'tab+mic',
    runsIn: 'offscreen',
    input: 'clip',
    hosts: ['https://api.openai.com/*'],
    sends:
      'Short audio clips (default 8 s, WebM/Opus) of the meeting tab and, if enabled, your microphone are uploaded to https://api.openai.com/v1/audio/transcriptions with your key. Silent clips are skipped. Only text comes back.',
  },
  {
    id: 'openai-realtime',
    label: 'OpenAI Realtime transcription (WebSocket, experimental)',
    key: 'openai',
    audio: 'tab+mic',
    runsIn: 'offscreen',
    input: 'pcm',
    hosts: ['https://api.openai.com/*'],
    sends:
      'A continuous 24 kHz 16-bit PCM stream of the meeting tab and, if enabled, your microphone is sent to wss://api.openai.com/v1/realtime with your key.',
  },
  {
    id: 'deepgram',
    label: 'Deepgram streaming',
    key: 'deepgram',
    audio: 'tab+mic',
    runsIn: 'offscreen',
    input: 'pcm',
    hosts: ['https://api.deepgram.com/*'],
    sends:
      'A continuous 16 kHz 16-bit PCM stream of the meeting tab and, if enabled, your microphone is sent to wss://api.deepgram.com/v1/listen with your key.',
  },
];

/**
 * @param {string} id
 * @returns {ProviderInfo | undefined}
 */
export function getProvider(id) {
  return PROVIDERS.find((p) => p.id === id);
}

/** Every host any provider may need (must equal manifest optional_host_permissions). */
export function allProviderHosts() {
  return [...new Set(PROVIDERS.flatMap((p) => p.hosts))].sort();
}
