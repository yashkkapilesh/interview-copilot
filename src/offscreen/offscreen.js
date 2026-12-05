// @ts-check
/**
 * Offscreen document: the only place that touches audio.
 *
 * - Opens the tab-capture stream and routes it back to the speakers so you can
 *   still hear the call (Chrome mutes a captured tab otherwise).
 * - Optionally opens the microphone (requires that you granted it once from
 *   the Settings page; offscreen documents cannot show a permission prompt).
 * - Creates one transcriber per source: tab = participant, mic = you.
 * - Sends finalised text segments to the side panel. Audio never leaves this
 *   page except to the provider you selected.
 *
 * Offscreen documents can only use chrome.runtime, so the config (including
 * the key) arrives in the start message from the service worker.
 */
import { OpenAIChunkedTranscriber } from '../lib/providers/openai-chunked.js';
import { OpenAIRealtimeTranscriber } from '../lib/providers/openai-realtime.js';
import { DeepgramTranscriber } from '../lib/providers/deepgram.js';
import { downsample, floatTo16BitPcm, isSilentClip, rms } from '../lib/providers/pcm.js';

/** @type {{ stop: () => Promise<void> }[]} */
let cleanups = [];
/** @type {AudioContext | null} */
let ctx = null;
/** @type {MediaStream[]} */
let streams = [];

/** @param {Record<string, unknown>} msg */
function toPanel(msg) {
  chrome.runtime.sendMessage({ target: 'panel', ...msg }).catch(() => {});
}

/**
 * @param {string} provider
 * @param {any} config
 * @param {'interviewer' | 'participant'} role
 */
function makeTranscriber(provider, config, role) {
  const common = {
    apiKey: String(config.apiKey || ''),
    language: String(config.language || ''),
    role,
    speaker: role === 'interviewer' ? 'You' : 'Participant',
    onSegment: (/** @type {any} */ seg) => toPanel({ type: 'segment', segment: seg }),
    onError: (/** @type {string} */ m) => toPanel({ type: 'capture-error', message: m }),
    onStatus: (/** @type {string} */ m) => toPanel({ type: 'capture-status', message: m }),
  };
  if (provider === 'openai-chunked') return new OpenAIChunkedTranscriber({ ...common, model: String(config.openaiModel) });
  if (provider === 'openai-realtime') return new OpenAIRealtimeTranscriber({ ...common, model: String(config.openaiRealtimeModel) });
  if (provider === 'deepgram') return new DeepgramTranscriber({ ...common, model: String(config.deepgramModel) });
  throw new Error(`Provider ${provider} does not use captured audio.`);
}

/**
 * Record standalone clips in a loop and hand non-silent ones to the transcriber.
 * @param {MediaStream} stream
 * @param {MediaStreamAudioSourceNode} source
 * @param {any} transcriber
 * @param {number} chunkSec
 */
function startClipLoop(stream, source, transcriber, chunkSec) {
  const analyser = /** @type {AudioContext} */ (ctx).createAnalyser();
  analyser.fftSize = 2048;
  source.connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  /** @type {number[]} */
  let levels = [];
  const levelTimer = setInterval(() => {
    analyser.getFloatTimeDomainData(buf);
    levels.push(rms(buf));
  }, 100);
  let running = true;
  /** @type {MediaRecorder | null} */
  let rec = null;
  /** @type {any} */
  let stopTimer = null;
  const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm';
  const cycle = () => {
    if (!running) return;
    /** @type {Blob[]} */
    const chunks = [];
    const startMs = Date.now();
    levels = [];
    const r = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 32000 });
    rec = r;
    r.ondataavailable = (e) => {
      if (e.data && e.data.size) chunks.push(e.data);
    };
    r.onstop = () => {
      const clipLevels = levels;
      const endMs = Date.now();
      if (chunks.length && !isSilentClip(clipLevels)) transcriber.pushClip(new Blob(chunks, { type: 'audio/webm' }), startMs, endMs);
      cycle();
    };
    r.start();
    stopTimer = setTimeout(() => r.state !== 'inactive' && r.stop(), chunkSec * 1000);
  };
  cycle();
  return {
    async stop() {
      running = false;
      clearTimeout(stopTimer);
      clearInterval(levelTimer);
      if (rec && rec.state !== 'inactive') rec.stop();
      await transcriber.stop();
    },
  };
}

/**
 * Stream PCM16 to a streaming transcriber via the AudioWorklet.
 * @param {MediaStreamAudioSourceNode} source
 * @param {any} transcriber
 */
async function startPcmStream(source, transcriber) {
  const ac = /** @type {AudioContext} */ (ctx);
  const node = new AudioWorkletNode(ac, 'pcm-capture');
  const sink = ac.createGain();
  sink.gain.value = 0; // keeps the worklet pulled without adding audio
  source.connect(node);
  node.connect(sink).connect(ac.destination);
  node.port.onmessage = (e) => {
    const frames = /** @type {Float32Array} */ (e.data);
    transcriber.pushPcm(floatTo16BitPcm(downsample(frames, ac.sampleRate, transcriber.sampleRate)));
  };
  await transcriber.start();
  return {
    async stop() {
      node.port.onmessage = null;
      node.disconnect();
      await transcriber.stop();
    },
  };
}

/** @param {{ streamId: string, config: any }} msg */
async function start(msg) {
  await stop();
  const config = msg.config || {};
  const provider = String(config.provider);
  const mode = provider === 'openai-chunked' ? 'clip' : 'pcm';
  const tabStream = await navigator.mediaDevices.getUserMedia({
    audio: /** @type {any} */ ({ mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: msg.streamId } }),
    video: false,
  });
  streams.push(tabStream);
  ctx = new AudioContext();
  if (mode === 'pcm') await ctx.audioWorklet.addModule('pcm-worklet.js');
  const tabSource = ctx.createMediaStreamSource(tabStream);
  tabSource.connect(ctx.destination); // keep the call audible

  /** @type {{ stream: MediaStream, source: MediaStreamAudioSourceNode, role: 'interviewer' | 'participant' }[]} */
  const sources = [{ stream: tabStream, source: tabSource, role: 'participant' }];
  let micOk = false;
  if (config.captureMic) {
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      streams.push(mic);
      sources.push({ stream: mic, source: ctx.createMediaStreamSource(mic), role: 'interviewer' }); // not routed to speakers
      micOk = true;
    } catch {
      toPanel({ type: 'capture-error', message: 'Microphone not available. Open Settings and click "Allow microphone" once, then restart. Continuing with tab audio only.' });
    }
  }
  for (const s of sources) {
    const t = makeTranscriber(provider, config, s.role);
    if (mode === 'clip') {
      await t.start();
      cleanups.push(startClipLoop(s.stream, s.source, t, Number(config.chunkSec) || 8));
    } else {
      cleanups.push(await startPcmStream(s.source, t));
    }
  }
  // If the user stops sharing (or the tab closes), end the session cleanly.
  tabStream.getAudioTracks()[0]?.addEventListener('ended', () => {
    toPanel({ type: 'capture-ended', reason: 'The tab stopped sharing audio.' });
    chrome.runtime.sendMessage({ target: 'background', type: 'capture-ended' }).catch(() => {});
  });
  return { ok: true, mic: micOk, sources: sources.map((s) => (s.role === 'participant' ? 'tab' : 'mic')) };
}

async function stop() {
  const list = cleanups;
  cleanups = [];
  for (const c of list) {
    try {
      await c.stop();
    } catch {
      /* ignore */
    }
  }
  for (const s of streams) s.getTracks().forEach((t) => t.stop());
  streams = [];
  if (ctx) await ctx.close().catch(() => {});
  ctx = null;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.target !== 'offscreen' || sender.id !== chrome.runtime.id) return false;
  const work = msg.type === 'start' ? start(msg) : msg.type === 'stop' ? stop().then(() => ({ ok: true })) : null;
  if (!work) return false;
  work.then(sendResponse, async (e) => {
    await stop();
    sendResponse({ ok: false, error: /** @type {Error} */ (e).message || String(e) });
  });
  return true;
});
