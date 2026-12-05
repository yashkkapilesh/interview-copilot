# Interview Copilot privacy policy

_Last updated: 2026-12-05_

Interview Copilot is an open-source Chrome extension (MIT license, source at
https://github.com/yashkkapilesh/interview-copilot). It has no backend server, no accounts and no
analytics. **The developer does not receive, store or have access to any of your data.**

## What the extension processes

- **Audio of the meeting tab you choose, and optionally your microphone**, only between you pressing
  Start and Stop (or closing the side panel). A red REC badge and a banner are shown the whole time.
- **Transcribed text** of that audio, kept in memory in the side panel to compute nudges and the summary.
- **Text you paste or import**, analysed in the side panel.
- **Settings and API keys** you enter, stored by Chrome on your device (see below).

## Where data goes

| Mode | Destination |
|---|---|
| Demo, paste/import | Nowhere. Processed only in your browser. |
| No-key mode (Web Speech API) | Chrome's built-in speech recognition. Depending on your Chrome version and settings this may run on-device or send microphone audio to Google's speech service under Google's terms. |
| OpenAI (chunked or Realtime) | Audio is sent to OpenAI (api.openai.com) with your API key, under your agreement with OpenAI. |
| Deepgram | Audio is sent to Deepgram (api.deepgram.com) with your API key, under your agreement with Deepgram. |

Only the provider you select is contacted, and only after you grant the extension access to that
provider's host. You can revoke access at any time in the extension's Settings page or in Chrome.

## Storage

- Settings: `chrome.storage.local` on your device.
- API keys: `chrome.storage.session` by default (held in memory and cleared when Chrome closes), or
  `chrome.storage.local` if you choose "Remember on this device". Keys are never synced and are only
  sent to their own provider. You can delete them in Settings.
- Transcripts and summaries are not stored by the extension. They exist in the side panel until you
  start a new session or close it, and in any export file you choose to download.

## Consent

You are responsible for telling participants that you are recording and transcribing and for getting
any consent required where you and they are. The extension reminds you and requires you to confirm
before audio capture starts.

## Children

The extension is not directed at children.

## Changes and contact

Changes to this policy are published in the repository. Questions: open an issue at
https://github.com/yashkkapilesh/interview-copilot/issues.
