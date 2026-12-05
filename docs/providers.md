# Transcription providers

Interview Copilot never needs a server of its own. Every mode below runs in your browser; cloud
providers are called directly from the extension with **your** key (BYOK).

| Mode | Runs in | Audio captured | What is sent, to whom | Key | Host permission requested at runtime |
|---|---|---|---|---|---|
| Demo | side panel | none | nothing (bundled transcript replayed locally) | none | none |
| Paste / import | side panel | none | nothing (text analysed locally) | none | none |
| No-key mode (Web Speech) | side panel | microphone | Chrome's built-in speech recognition. On-device is requested when Chrome supports it; otherwise Chrome may send the mic audio to Google's speech service. | none | none |
| OpenAI chunked (recommended) | offscreen document | meeting tab + optional mic | ~8 s WebM/Opus clips to `https://api.openai.com/v1/audio/transcriptions`. Silent clips are skipped. The previous clip's text is sent as the `prompt` for continuity. | OpenAI | `https://api.openai.com/*` |
| OpenAI Realtime (experimental) | offscreen document | meeting tab + optional mic | continuous 24 kHz PCM16 to `wss://api.openai.com/v1/realtime?intent=transcription` | OpenAI | `https://api.openai.com/*` |
| Deepgram | offscreen document | meeting tab + optional mic | continuous 16 kHz PCM16 to `wss://api.deepgram.com/v1/listen` | Deepgram | `https://api.deepgram.com/*` |

Only transcribed **text** comes back. The nudge engine, coverage checklist, summary and exports run
locally and never send anything.

## How speakers are labelled

There is no diarisation. Each audio source gets its own transcriber:

- **Meeting tab audio** is labelled *participant* (meeting apps do not play your own voice back to you).
- **Your microphone** is labelled *interviewer*.

That is why talk ratio needs the microphone option. In no-key mode the browser recogniser hears one
microphone, so you tell it who is speaking with the **Me / Them** toggle (keys `M` / `T`).

## Audio pipeline

```
side panel --start--> service worker --tabCapture.getMediaStreamId--> offscreen document
offscreen: getUserMedia(tab stream) -> AudioContext -> speakers   (keeps the call audible)
                                     -> MediaRecorder clips      (OpenAI chunked)
                                     -> AudioWorklet PCM frames  (Realtime / Deepgram)
           getUserMedia(mic)         -> same, never routed to speakers
offscreen --segment {role, text, startMs, endMs}--> side panel --> nudge engine
```

Closing the side panel disconnects its port and the service worker stops the capture and closes the
offscreen document. The toolbar icon shows a red **REC** badge while audio is captured, the panel
shows a recording banner, and Chrome shows its own tab-capture indicator.

## The provider interface

All providers live in `src/lib/providers/` and share one shape:

```js
const t = new SomeTranscriber({ apiKey, model, language, role, speaker, onSegment, onError, onStatus });
await t.start();
t.pushPcm(int16Array);                  // streaming providers, mono PCM16 at t.sampleRate
await t.pushClip(blob, startMs, endMs); // chunked providers, one standalone audio file per call
await t.stop();
// onSegment({ role, speaker, text, startMs, endMs }) with epoch-millisecond times
```

Network objects are injected (`fetchImpl`, `WebSocketImpl`, `now`, timers), so every provider is unit
tested in `tests/providers.test.mjs` with fakes. Only real audio and real network calls are untested.

## Adding a provider

1. Add a class in `src/lib/providers/<name>.js` implementing the interface above. Keep pure helpers
   (URL builders, message parsers) exported so they can be tested.
2. Register it in `src/lib/providers/registry.js` with `hosts` and a plain-language `sends` statement.
3. Add its host to `optional_host_permissions` and its origin to `connect-src` in `manifest.json`
   (`npm run lint` checks they match the registry).
4. Wire it in `src/offscreen/offscreen.js` (`makeTranscriber`).
5. Add tests with a fake fetch/WebSocket, and a row to the table above.

## Notes and caveats

- Browsers cannot set headers on WebSockets, so OpenAI Realtime receives the key as a WebSocket
  sub-protocol (`openai-insecure-api-key.<key>`) and Deepgram as the `token` sub-protocol. Both are
  the providers' documented browser methods; traffic is TLS to the provider only. Use keys with
  spending limits, or prefer the chunked OpenAI provider (standard `Authorization` header).
- Realtime event names follow OpenAI's transcription-session API at the time of writing. If they
  change, the chunked provider (stable REST endpoint) keeps working.
- Offscreen documents cannot show a microphone prompt. Grant the microphone once from the Settings
  page ("Allow microphone").
- `chrome.tabCapture` only works after you invoke the extension on the meeting tab (click the toolbar
  icon there). Chrome pages and the Web Store cannot be captured.
