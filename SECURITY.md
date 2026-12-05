# Security Policy

## Supported versions

| Version | Supported |
|---|---|
| 0.1.x | yes |
| < 0.1 | no |

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub: **Security > Report a vulnerability** on
https://github.com/yashkkapilesh/interview-copilot (private vulnerability reporting). Do not open a
public issue for security problems.

We aim to acknowledge reports within **3 business days**, give an initial assessment within
**7 days**, and ship a fix for confirmed high-severity issues within **30 days**. We will credit you in
the release notes unless you prefer otherwise.

## Scope

In scope:
- The Chrome extension (`manifest.json`, `src/`): permission misuse, CSP bypasses, XSS in the side
  panel, settings page or exported reports, API key leakage, audio captured or sent without the
  user's action, capture that keeps running after the user stops or closes the panel.
- The CLI and library (`bin/`, `src/lib/`): unsafe handling of untrusted transcript files, XSS in
  generated HTML/SVG/Markdown.
- Packaging and CI scripts.

Out of scope: vulnerabilities in Chrome itself or in third-party transcription providers, and issues
that require a malicious extension or full control of the user's machine.

## Threat model (local-first)

- **Untrusted input**: transcripts (pasted, imported or produced by a provider) are treated as
  untrusted. Text is only ever inserted with `textContent`; exported HTML/SVG escape all text and
  carry a `default-src 'none'` CSP; inputs are capped at 5 MB; JSON is parsed with `JSON.parse` only.
- **No remote code**: the extension CSP is `script-src 'self'; object-src 'none'`, there are no CDNs,
  no `eval`, no inline scripts, and `npm run lint` fails the build if any appear.
- **Network**: only the provider the user selects is contacted, over HTTPS/WSS, after the user grants
  the matching optional host permission. Demo, paste, CLI and skill make no network calls.
- **API keys**: stored by Chrome in `chrome.storage.session` (default, memory only) or, if the user
  opts in, `chrome.storage.local` (unencrypted in the Chrome profile). Keys are passed to the
  offscreen document in a runtime message, sent only to their own provider, and never logged or
  synced. Browser WebSockets cannot carry an `Authorization` header, so realtime providers receive the
  key as a WebSocket sub-protocol, as documented by those providers.
- **Audio**: captured only after an explicit Start (with a consent checkbox), always visible (REC
  badge, panel banner, Chrome indicator), and stopped when the panel closes.
