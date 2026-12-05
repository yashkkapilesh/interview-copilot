import { test } from 'node:test';
import assert from 'node:assert/strict';
import { downsample, floatTo16BitPcm, bytesToBase64, rms, isSilentClip } from '../src/lib/providers/pcm.js';
import { OpenAIChunkedTranscriber, buildTranscriptionForm, cleanTranscriptText, describeHttpError, OPENAI_TRANSCRIBE_URL } from '../src/lib/providers/openai-chunked.js';
import { OpenAIRealtimeTranscriber, buildSessionUpdate, parseRealtimeEvent, realtimeProtocols } from '../src/lib/providers/openai-realtime.js';
import { DeepgramTranscriber, buildDeepgramUrl, parseDeepgramMessage, deepgramProtocols } from '../src/lib/providers/deepgram.js';
import { WebSpeechTranscriber } from '../src/lib/providers/webspeech.js';
import { createReplay } from '../src/lib/providers/demo.js';
import { PROVIDERS, allProviderHosts } from '../src/lib/providers/registry.js';

test('PCM helpers', () => {
  assert.deepEqual([...downsample(new Float32Array([1, 1, 0, 0, -1, -1]), 48000, 16000)], [2 / 3, -2 / 3].map((x) => Math.fround(x)));
  assert.deepEqual([...floatTo16BitPcm(new Float32Array([0, 1, -1, 2]))], [0, 32767, -32768, 32767]);
  assert.equal(bytesToBase64(new Int16Array([1])), 'AQA=');
  assert.equal(rms(new Float32Array([0.5, -0.5])), 0.5);
  assert.ok(isSilentClip([0, 0.001, 0.002]));
  assert.ok(!isSilentClip([0, 0.2, 0.3, 0.1]));
});

test('registry: every audio provider declares hosts and a privacy statement', () => {
  for (const p of PROVIDERS) {
    assert.ok(p.sends.length > 20, p.id);
    if (p.runsIn === 'offscreen') assert.ok(p.hosts.length && p.key, p.id);
  }
  assert.deepEqual(allProviderHosts(), ['https://api.deepgram.com/*', 'https://api.openai.com/*']);
});

test('OpenAI chunked: request shape, ordering, hallucination filter and errors (fake fetch)', async () => {
  /** @type {any[]} */
  const calls = [];
  const replies = [{ ok: true, json: async () => ({ text: 'Hello there.' }) }, { ok: true, json: async () => ({ text: 'Thank you.' }) }, { ok: false, status: 401 }];
  const fakeFetch = async (url, init) => {
    calls.push({ url, init });
    return replies.shift();
  };
  const segs = [];
  const errs = [];
  const t = new OpenAIChunkedTranscriber({ apiKey: 'sk-test', model: 'm', language: 'en-US', role: 'participant', speaker: 'P', fetchImpl: fakeFetch, onSegment: (s) => segs.push(s), onError: (e) => errs.push(e) });
  await t.start();
  t.pushClip(new Blob(['a']), 0, 1000);
  t.pushClip(new Blob(['b']), 1000, 2000);
  await t.pushClip(new Blob(['c']), 2000, 3000);
  assert.equal(calls.length, 3);
  assert.equal(calls[0].url, OPENAI_TRANSCRIBE_URL);
  assert.equal(calls[0].init.headers.Authorization, 'Bearer sk-test');
  assert.equal(calls[0].init.credentials, 'omit');
  assert.equal(calls[0].init.body.get('language'), 'en');
  assert.deepEqual(segs, [{ role: 'participant', speaker: 'P', text: 'Hello there.', startMs: 0, endMs: 1000 }]);
  assert.match(errs[0], /401/);
  assert.equal(calls[1].init.body.get('prompt'), 'Hello there.', 'previous text is passed as context');
  assert.equal(cleanTranscriptText('[Music]'), '');
  assert.match(describeHttpError(429), /Rate limited/);
  assert.equal(buildTranscriptionForm({ blob: new Blob(['x']), model: 'm' }).get('response_format'), 'json');
  assert.throws(() => new OpenAIChunkedTranscriber({ apiKey: '', model: 'm', role: 'participant', speaker: 'P', onSegment() {} }));
});

class FakeWS {
  static last = null;
  constructor(url, protocols) {
    this.url = url;
    this.protocols = protocols;
    this.sent = [];
    this.readyState = 1;
    FakeWS.last = this;
    setTimeout(() => this.onopen?.(), 0);
  }
  send(d) {
    this.sent.push(d);
  }
  close() {
    this.readyState = 3;
  }
}

test('OpenAI realtime: protocols, session update, event parsing and segments (fake WebSocket)', async () => {
  assert.deepEqual(realtimeProtocols('k').slice(0, 2), ['realtime', 'openai-insecure-api-key.k']);
  assert.equal(buildSessionUpdate({ model: 'm', language: 'de-DE' }).session.input_audio_transcription.language, 'de');
  assert.equal(parseRealtimeEvent('not json'), null);
  assert.deepEqual(parseRealtimeEvent(JSON.stringify({ type: 'error', error: { message: 'bad' } })), { type: 'error', message: 'bad' });
  let now = 1000;
  const segs = [];
  const t = new OpenAIRealtimeTranscriber({ apiKey: 'k', model: 'm', role: 'interviewer', speaker: 'You', WebSocketImpl: FakeWS, now: () => now, onSegment: (s) => segs.push(s) });
  await t.start();
  const ws = FakeWS.last;
  assert.equal(JSON.parse(ws.sent[0]).type, 'transcription_session.update');
  t.pushPcm(new Int16Array([1, 2]));
  assert.equal(JSON.parse(ws.sent[1]).type, 'input_audio_buffer.append');
  ws.onmessage({ data: JSON.stringify({ type: 'input_audio_buffer.speech_started', item_id: 'a' }) });
  now = 4000;
  ws.onmessage({ data: JSON.stringify({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'a', transcript: ' Why? ' }) });
  assert.deepEqual(segs, [{ role: 'interviewer', speaker: 'You', text: 'Why?', startMs: 1000, endMs: 4000 }]);
  await t.stop();
});

test('Deepgram: URL, auth protocol, message parsing and segments (fake WebSocket)', async () => {
  const url = new URL(buildDeepgramUrl({ model: 'nova-3', language: 'en' }));
  assert.equal(url.protocol, 'wss:');
  assert.equal(url.searchParams.get('encoding'), 'linear16');
  assert.equal(url.searchParams.get('sample_rate'), '16000');
  assert.deepEqual(deepgramProtocols('k'), ['token', 'k']);
  assert.equal(parseDeepgramMessage(JSON.stringify({ type: 'Results', is_final: false, channel: { alternatives: [{ transcript: 'x' }] } })), null);
  const segs = [];
  const t = new DeepgramTranscriber({ apiKey: 'k', model: 'nova-3', role: 'participant', speaker: 'P', WebSocketImpl: FakeWS, now: () => 10000, setIntervalImpl: () => 1, clearIntervalImpl: () => {}, onSegment: (s) => segs.push(s) });
  await t.start();
  const ws = FakeWS.last;
  t.pushPcm(new Int16Array([5, 6, 7]));
  assert.equal(ws.sent[0].byteLength, 6);
  ws.onmessage({ data: JSON.stringify({ type: 'Results', is_final: true, start: 2, duration: 1.5, channel: { alternatives: [{ transcript: 'It broke.' }] } }) });
  assert.deepEqual(segs, [{ role: 'participant', speaker: 'P', text: 'It broke.', startMs: 12000, endMs: 13500 }]);
  await t.stop();
  assert.deepEqual(JSON.parse(ws.sent[1]), { type: 'CloseStream' });
});

test('Web Speech: final results become segments with the toggled speaker (fake recogniser)', async () => {
  let rec;
  class FakeRec {
    constructor() {
      rec = this;
      this.processLocally = false;
    }
    start() {}
    stop() {}
  }
  const segs = [];
  let role = 'interviewer';
  const t = new WebSpeechTranscriber({ Recognition: FakeRec, onDevice: true, now: () => 5000, getSpeaker: () => ({ role, speaker: role }), onSegment: (s) => segs.push(s) });
  await t.start();
  assert.equal(rec.processLocally, true);
  assert.equal(rec.continuous, true);
  role = 'participant';
  rec.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: 'it is slow' }], { isFinal: true }), Object.assign([{ transcript: 'interim' }], { isFinal: false })] });
  assert.equal(segs.length, 1);
  assert.equal(segs[0].role, 'participant');
  await t.stop();
});

test('demo replay schedules turns on a scaled clock (fake timers)', () => {
  const timers = [];
  const seen = [];
  let done = false;
  const turns = [{ start: 0 }, { start: 10 }, { start: 30 }].map((t, i) => ({ ...t, speaker: 'x', role: 'participant', text: String(i), end: t.start + 1 }));
  const r = createReplay(turns, { speed: 10, onTurn: (t) => seen.push(t.text), onDone: () => (done = true), setTimer: (fn, ms) => timers.push({ fn, ms }) });
  while (timers.length) timers.shift().fn();
  assert.deepEqual(seen, ['0', '1', '2']);
  assert.ok(done);
  r.stop();
  const t2 = [];
  const r2 = createReplay(turns, { speed: 10, onTurn: () => assert.fail('stopped'), setTimer: (fn, ms) => t2.push({ fn, ms }), clearTimer: () => {} });
  assert.equal(t2[0].ms, 0);
  r2.stop();
  t2[0].fn();
});
