# Changelog

## Unreleased

- Add a script-free report section index, keyboard skip link, mobile navigation, print styles, and explicit table header scope.
- Refine the interview side panel hierarchy, nudge area, and reduced-motion behavior.

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed
- Redesigned every surface around the live coverage heatmap: side panel (one large nudge, talk split, live heatmap), settings page, HTML report (finding as the title, indigo band, heatmap table), heatmap SVG, a full-size 1200x630 share card (it used to render small inside an empty frame), extension icon and terminal output (aligned, NO_COLOR aware).
- Bundled Schibsted Grotesk and JetBrains Mono (OFL); embedded in exported HTML and SVG.

## [0.1.0] - 2026-12-05

### Added
- Chrome Manifest V3 extension with a side panel for Google Meet, Zoom (web) and Teams (web) tabs.
- Tab audio capture via `chrome.tabCapture` and an offscreen document (call stays audible), optional microphone.
- Transcription modes: OpenAI chunked upload, OpenAI Realtime (experimental), Deepgram streaming, no-key Web Speech API, paste/import (txt, Otter, VTT, SRT, JSON) and a keyless demo replay.
- Deterministic nudge engine: leading, pitching, hypothetical, closed, stacked questions, monologues, "ask why" prompts, missed follow-ups, talk-ratio gauge, coverage gaps and wrap-up reminder, with a rate limiter and quiet/normal/chatty presets.
- Coverage checklist with discovery, stakeholder, churn and usability templates plus custom topics.
- Post-call summary with a 0-100 score, coverage heatmap (topics x time) and exports to self-contained HTML, SVG, Markdown, JSON and a share card; transcript only on request; optional redaction.
- Security: minimal permissions, runtime-requested optional host permissions, strict CSP, keys in session storage by default, REC badge, consent gate.
- Offline CLI (`interview-copilot`) and an agent skill for saved transcripts.
- Store packaging script, store listing copy and privacy policy, generated icons.

[Unreleased]: https://github.com/yashkkapilesh/interview-copilot/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/yashkkapilesh/interview-copilot/releases/tag/v0.1.0
