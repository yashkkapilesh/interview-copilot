# interview-copilot

A Chrome side panel for PMs and BAs running customer and stakeholder interviews: it listens to your Meet, Zoom (web) or Teams (web) call, nudges you sparingly ("ask why", "you haven't covered pricing", "that was leading") and leaves you a coverage heatmap of what you covered and when. An offline CLI applies the same rules to saved transcripts.

[![Share card: Decision process never came up, interview score 36 of 100, with the coverage heatmap](examples/output/discovery-interview.card.svg)](examples/output/discovery-interview.report.html)

[![CI](https://github.com/yashkkapilesh/interview-copilot/actions/workflows/ci.yml/badge.svg)](https://github.com/yashkkapilesh/interview-copilot/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)
![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-3d1fd6)
![No runtime deps](https://img.shields.io/badge/runtime%20deps-0-success)

## What's New

- **v0.1.0 (2026-12-05)**: first release. Chrome MV3 side panel with live nudges, coverage checklist with four templates, post-call coverage heatmap and exports, five transcription modes (OpenAI chunked, OpenAI Realtime, Deepgram, no-key browser speech, paste/import) plus a keyless demo, and an offline CLI and agent skill that apply the same rules to saved transcripts.

| During the call (demo mode) | After the call |
|---|---|
| ![Side panel during a call: one nudge, the talk split and the live coverage heatmap](docs/screenshot-live.png) | ![Side panel summary: the finding, key figures and the coverage heatmap](docs/screenshot-summary.png) |

The exported HTML report ([open the example](examples/output/discovery-interview.report.html)):

![HTML report: the finding on an indigo band, key figures, and the coverage heatmap](docs/report.png)

## Why

Interviewers miss follow-ups and checklist coverage while they are busy listening and taking notes. You notice afterwards, reading the transcript: the participant said "it's a nightmare" and you moved on to the next question; you never asked how they buy software; you asked three leading questions in a row. Interview Copilot catches those moments **during** the call, stays quiet the rest of the time, and leaves you with a picture of what you covered and when.

## Quickstart

### Chrome extension (load unpacked)

```bash
git clone https://github.com/yashkkapilesh/interview-copilot.git
```

1. Open `chrome://extensions`, switch on **Developer mode** (top right).
2. Click **Load unpacked** and pick the `interview-copilot` folder (the one with `manifest.json`).
3. Pin **Interview Copilot** and click its icon. The side panel opens.
4. Keyless demo: choose **Demo: replay a bundled sample interview** and press **Start demo**. The current nudge, the you-versus-them talk split and a live coverage heatmap update as the replay runs, then the summary appears.

For a real call: open the meeting tab, click the toolbar icon **on that tab** (Chrome requires this before tab capture), pick a mode, tick the consent box, press **Start listening**. Add keys and grant the microphone once in **Settings**.

Store-ready zip: `npm run package` writes `dist/interview-copilot-0.1.0.zip`.

### CLI (offline, same rules)

```bash
npx interview-copilot --demo                           # keyless demo on the bundled interview
npx interview-copilot my-call.vtt --interviewer "Priya" --format html -o report.html
```

From source (Node >= 20, zero dependencies):

```bash
git clone https://github.com/yashkkapilesh/interview-copilot.git && cd interview-copilot
node bin/interview-copilot-cli.mjs --demo
npm test && npm run lint
```

## Sample output

Real output of `npx interview-copilot --demo` (trimmed; on a terminal the score and heatmap are in colour, `NO_COLOR=1` turns that off):

```text
interview-copilot  Demo: customer discovery interview  sample-interview.txt

Decision process never came up
Score 36/100 needs work
  talked         35%  (target < 30%)
  covered        7/8  topics
  follow-ups    5/10  signals
  length       19:12  48 questions

Coverage over time  keyword hits per 4-min block
                        0-4   4-8   8-12  12-16 16-20   hits
  Current workflow      █████ ░░░░░ ·     ·     ·          6
  Pain points           ▒▒▒▒▒ ░░░░░ ▒▒▒▒▒ ·     ·          5
  Current workaround    ▒▒▒▒▒ ▒▒▒▒▒ ·     ░░░░░ ░░░░░      6
  Last time it happened ▒▒▒▒▒ ▒▒▒▒▒ ·     ·     ·          4
  Frequency & impact    ░░░░░ ░░░░░ ░░░░░ ·     ·          3
  Alternatives tried    ·     █████ ▒▒▒▒▒ ░░░░░ ·          8
  Pricing & budget      ·     ·     ·     ·     █████      5
  Decision process      never came up                      0
  · none  ░ ▒ ▓ █ fewer to more

Moments to revisit  20 flagged, 12 would have been nudged live
  Neutrality (4)
  02:01  leading: "Don't you find matching six thousand invoices by hand…"
         Try "How do you feel about…?" or "Walk me through…" so the answer is
         theirs, not yours.
  04:47  pitching: "Would you use something like that?"
         Ask about the last time they hit the problem, not about your solution.
  05:16  pitching: "And would you recommend it to other AP teams?"
         Ask about the last time they hit the problem, not about your solution.
  10:09  pitching: "What do you think of our concept?"
         Ask about the last time they hit the problem, not about your solution.
  ...
```

Generated reports for four example interviews (discovery, stakeholder VTT, redacted churn JSON, usability test with custom topics) are in [`examples/output/`](examples/output/): self-contained HTML, heatmap SVG, share card SVG, Markdown and JSON.

Badge for your research repo (from the JSON `badge` field): `![interview score](https://img.shields.io/badge/interview%20score-36%2F100-red)`

## Why not ChatPRD / Dovetail / Otter / Gong?

Those tools summarise **what the customer said**, after the call, on their servers. Interview Copilot coaches **how you are interviewing**, during the call, in your browser. Its rules are deterministic regex and word lists you can read and change, so the same transcript always gets the same nudges and score, and nothing has to leave your machine (demo, paste and CLI modes make no network calls at all). Use it alongside your research repository, not instead of it.

## How it works

### Nudges (live)

| Nudge | Fires when | Severity |
|---|---|---|
| Leading | Question embeds the answer: "Don't you…", "Wouldn't…", "…, right?", "surely", "I assume", "How frustrating…" | high |
| Pitching | "Would you use / pay / buy…", "What do you think of our…", "We're building a…", or a long interviewer turn about your product | high |
| Hypothetical | "Would you…", "If we built…", "Imagine…", "In the future…", "How likely…" (task prompts like "Where would you start?" are allowed) | medium |
| Closed | Yes/no question starting with do/is/are/can/…; only nudged after two in a row. Logistics ("Is it okay if I record?"), "anything else?" and either/or questions are exempt | low |
| Stacked | Two or more real questions in one turn ("Tell me about X. What happened?" is fine) | medium |
| Monologue | An interviewer turn of 90+ words | medium |
| Ask why | Participant signal: emotion ("nightmare", "furious", "drives me crazy"), workaround ("spreadsheet", "manually"), pain, cost/time ("60 hours", "$800"), a specific story ("last week"), absolutes ("never") | low |
| Missed follow-up | The interviewer's next real turn after a signal has no follow-up ("why", "tell me more", "walk me through", "what happened", or echoing their word) | medium |
| Talk ratio | Your share of words goes above 45% (after 2 minutes and 150 words) | medium |
| Coverage gap | "You haven't covered *Pricing* yet" after 10 minutes, one topic at a time | medium |
| Wrap-up | 5 minutes before the planned end with topics still uncovered | medium |

**It stays quiet.** A deterministic rate limiter allows at most one nudge per 45 s and four per 5 minutes ("normal"), with per-kind cooldowns; leading and pitching nudges may cut in sooner. Everything is still recorded for the summary. Presets: *quiet* (2 per 5 min), *normal*, *chatty* (practice). The engine never reads the wall clock, so replaying a transcript gives exactly the nudges you would have seen live.

### Coverage checklist

Topics have keywords and synonyms, matched with light stemming ("price" also matches "pricing", "sign off" matches "signed off" and "sign-off"). Templates: **customer discovery**, **stakeholder**, **churn / exit**, **usability test**. Or write your own in Settings, one per line: `Decision process: decide, approve, sign off, procurement`. The live meter shows which topics are covered; the heatmap shows topics × time segments.

### Score (post-call)

Starts at 100 and subtracts capped penalties. It grades the interview, never the people in it.

| Dimension | Rule | Max penalty |
|---|---|---:|
| Listening (talk ratio) | -1 per percentage point above 30% | 25 |
| Neutrality: leading questions | -6 each | 24 |
| Neutrality: pitching | -6 each | 18 |
| Past focus: hypotheticals | -3 each | 12 |
| Craft: stacked questions | -2 each | 8 |
| Craft: closed questions | -1 each beyond the first 3 | 8 |
| Craft: long interviewer turns | -2 each | 6 |
| Follow-up depth: missed follow-ups | -4 each | 16 |
| Coverage: uncovered topics | -15 × share of topics not covered | 15 |

Bands: 85+ Strong, 70+ Solid, 55+ Mixed, below that Needs work.

## Transcription modes

| Mode | Needs a key | What it hears |
|---|---|---|
| Demo | no | bundled sample interview, replayed at 20× (configurable) |
| Paste / import | no | `.txt` ("Name: text", timestamps optional), Otter-style, WebVTT (Zoom/Teams/Meet), SRT, JSON |
| No-key mode (Web Speech API) | no | your microphone; use the Me/Them toggle (M/T keys) to label speakers |
| OpenAI chunked upload (recommended) | OpenAI | meeting tab + your mic, ~8 s clips |
| OpenAI Realtime (experimental) | OpenAI | meeting tab + your mic, streamed |
| Deepgram streaming | Deepgram | meeting tab + your mic, streamed |

The meeting tab stays audible while captured. Tab audio is labelled as the participant and your microphone as you, which is how talk ratio works without diarisation. Details, the provider interface and how to add one: [`docs/providers.md`](docs/providers.md).

## Privacy

| | |
|---|---|
| Nudge engine, coverage, summary, exports | Always local. No analytics, no telemetry, no remote code, no CDN. |
| Demo, paste/import, CLI, skill | No network calls at all. |
| No-key mode | Microphone audio goes to Chrome's Web Speech recognition. On-device is requested when supported; otherwise Chrome may send it to Google's speech service. |
| OpenAI chunked | ~8 s WebM/Opus clips of the tab (and your mic, if enabled) to `api.openai.com/v1/audio/transcriptions`. Silent clips are skipped. |
| OpenAI Realtime | Continuous 24 kHz PCM of the tab (and mic) to `wss://api.openai.com/v1/realtime`. |
| Deepgram | Continuous 16 kHz PCM of the tab (and mic) to `wss://api.deepgram.com/v1/listen`. |

- **Permissions**: `sidePanel`, `tabCapture`, `offscreen`, `storage`, `activeTab`. No content scripts, no `host_permissions`; provider hosts are `optional_host_permissions`, requested at runtime only for the provider you pick, and revocable in Settings.
- **CSP**: `script-src 'self'; object-src 'none'`, `connect-src` limited to the two provider APIs. No inline scripts, no `eval`, no HTML string injection (enforced by `npm run lint`).
- **Keys**: stored in `chrome.storage.session` by default (memory only, gone when Chrome closes), or `chrome.storage.local` if you choose "Remember" (unencrypted in your Chrome profile; there is a clear warning). Keys are never synced, logged or sent anywhere except their own provider.
- **Recording is visible**: red REC badge on the toolbar icon, a recording banner in the panel, plus Chrome's own capture indicator. Closing the panel stops capture.
- **Consent**: audio modes cannot start until you tick "I've told everyone and they agreed". Tell participants you are recording and transcribing; some jurisdictions require all-party consent.
- **Exports** omit the transcript unless you tick "Include the transcript", and can redact emails and phone numbers. Generated HTML carries `default-src 'none'` CSP and escapes all text. The CLI has `--redact --names "A,B"`.

Store listing copy and the privacy policy text are in [`store/`](store/).

## Use it with your agent (Claude Code, Codex, Cursor, Gemini CLI)

The skill in [`skill/interview-copilot/SKILL.md`](skill/interview-copilot/SKILL.md) runs the deterministic CLI on a saved transcript and then writes coaching commentary on top.

- **Claude Code**: `cp -r skill/interview-copilot ~/.claude/skills/` then ask "audit this interview transcript".
- **Codex / Cursor / Gemini CLI**: point the agent at the same `SKILL.md` (for example reference it from `AGENTS.md`, a Cursor rule, or `GEMINI.md`).

## In CI (optional)

The CLI exits `2` when a gate fails, so you can check interview transcripts committed to a research repo:

```yaml
- uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0
  with: { node-version: 22 }
- run: npx --yes interview-copilot research/interviews/latest.vtt --fail-under 60 --format md >> "$GITHUB_STEP_SUMMARY"
```

## CLI reference

```text
interview-copilot <transcript> [options]
  -i, --interviewer NAME[,NAME]  who is interviewing (default: auto-detect)
  -t, --template ID              discovery | stakeholder | churn | usability
      --topics FILE              custom topics (JSON or "Label: kw, kw" lines)
  -f, --format FMT               text | json | md | html | svg | card
  -o, --out FILE / --out-dir DIR
      --include-transcript       include the transcript in exports
      --redact [--names A,B]     redact emails, phones and names first
      --quietness, --planned-minutes, --reminder-minutes, --segments, --title
      --fail-under N             exit 2 if score < N
      --max-warnings N           exit 2 if more than N issues
```

## Configuration (extension Settings page)

Mode; keys and where to store them; provider access (grant / revoke); microphone grant; models (`gpt-4o-mini-transcribe`, `nova-3` by default; editable); language; clip length; checklist template or custom topics; "you haven't covered X" delay (10 min); planned length (30 min); how chatty (quiet / normal / chatty); talk-ratio warning threshold (45%); demo speed.

## Project layout

```text
manifest.json            MV3 manifest (minimal permissions, strict CSP)
src/background.js        service worker: side panel, tab capture stream id, REC badge
src/offscreen/           audio: tab capture (kept audible), mic, MediaRecorder / AudioWorklet
src/sidepanel/           live UI and summary/export
src/options/             settings, keys, permissions
src/lib/engine/          nudge engine, rules, coverage, templates, rate limiter (pure, tested)
src/lib/providers/       transcription providers (pure helpers + injected network)
src/lib/report/          summary, score, heatmap, HTML/SVG/MD/JSON exporters, design tokens
src/shared/              DOM helpers, storage, shared panel/settings stylesheet
src/assets/fonts/        Schibsted Grotesk and JetBrains Mono (WOFF2, OFL)
bin/                     offline CLI
scripts/                 lint, icons (pure-Node PNG encoder), store zip, examples
```

## Roadmap

- Optional LLM commentary on the summary (Anthropic, OpenAI-compatible or local Ollama), off by default
- Per-question rewrite suggestions in the export
- Interview guide import (your planned questions become checklist topics)
- Localised rule packs (German, Spanish, French)
- Firefox / Edge packaging

Ideas and rule proposals welcome: open an issue with the **New rule** template.

## Contributing

PRs are welcome, especially new rules, templates, transcript formats and providers. See [CONTRIBUTING.md](CONTRIBUTING.md). Run `npm run lint && npm test` before you push. To record a terminal demo, run `vhs docs/demo.tape`.

## Part of the PM tools family

Small, local-first, deterministic tools for product managers and business analysts:

- [momtest-lint](https://github.com/yashkkapilesh/momtest-lint): grades the interviewer, not the interview: a deterministic Interviewer Score for customer-interview transcripts
- [contradiction-miner](https://github.com/yashkkapilesh/contradiction-miner): research synthesis that surfaces disagreement (tensions backed by verified quotes) instead of averaging it away
- [pulse](https://github.com/yashkkapilesh/pulse): what the internet said about your product in the last 30 days, as a weekly digest
- [churn-autopsy](https://github.com/yashkkapilesh/churn-autopsy): a cause-of-death certificate and coroner's report for every customer you lost
- [interview-copilot](https://github.com/yashkkapilesh/interview-copilot): **this repo**
- [prdroast](https://github.com/yashkkapilesh/prdroast): roast my PRD: a deterministic 12-dimension critic with a shareable score card
- [reqlint](https://github.com/yashkkapilesh/reqlint): ESLint for requirements: 25 EARS/INCOSE rules, SARIF, GitHub Action and VS Code extension
- [spec-bridge](https://github.com/yashkkapilesh/spec-bridge): compiles a PRD into GitHub Spec Kit / OpenSpec specs with EARS criteria and a gap report
- [receipts](https://github.com/yashkkapilesh/receipts): an evidence-graded PRD: every claim tagged Evidence / Assumption / Opinion and linked to its source
- [edge-oracle](https://github.com/yashkkapilesh/edge-oracle): the unhappy-path generator: turns a user story into a ranked edge-case matrix and Gherkin
- [rice-calibrate](https://github.com/yashkkapilesh/rice-calibrate): a forecasting score for PMs
- [hippo-detector](https://github.com/yashkkapilesh/hippo-detector): roadmap provenance for PMs and product ops: tags every roadmap item by where it came from (customer evidence, product data, exec request, competitor parity, tech debt, unknown) with a confidence and the reason, then prints your Roadmap DNA: '38% HiPPO'
- [roadmap-timemachine](https://github.com/yashkkapilesh/roadmap-timemachine): churn analytics for roadmaps
- [statusd](https://github.com/yashkkapilesh/statusd): cross-tool status diffs for PMs and TPMs
- [trace-graph](https://github.com/yashkkapilesh/trace-graph): why does this feature exist?
- [premortem](https://github.com/yashkkapilesh/premortem): A red-team panel for product bets
- [spec-drift](https://github.com/yashkkapilesh/spec-drift): did we build what we specified?
- [decision-ledger](https://github.com/yashkkapilesh/decision-ledger): product decisions vanish into Slack
- [meeting-receipt](https://github.com/yashkkapilesh/meeting-receipt): the cost and outcome of every meeting
- [launch-gate](https://github.com/yashkkapilesh/launch-gate): launch readiness in CI
- [alignment-radar](https://github.com/yashkkapilesh/alignment-radar): do we actually agree?
- [exec-lens](https://github.com/yashkkapilesh/exec-lens): read any PRD or spec through three lenses: a 3-line exec brief, a sales FAQ and a legal/risk view, each line linked to its source paragraph
- [ab-sanity](https://github.com/yashkkapilesh/ab-sanity): would your A/B test survive a stats reviewer?
- [metric-tree](https://github.com/yashkkapilesh/metric-tree): north-star decomposition for PMs
- [post-launch-review](https://github.com/yashkkapilesh/post-launch-review): the post-launch review nobody runs, in one command
- [track-audit](https://github.com/yashkkapilesh/track-audit): tracking plan vs code
- [uat-runner](https://github.com/yashkkapilesh/uat-runner): from acceptance criteria to a recorded UAT run
- [screen2process](https://github.com/yashkkapilesh/screen2process): as-is processes from screen recordings and click logs
- [rules-archaeologist](https://github.com/yashkkapilesh/rules-archaeologist): business rules dug out of legacy code
- [change-impact](https://github.com/yashkkapilesh/change-impact): diff two versions of a BRD or PRD and see which Jira/Linear stories, tests and API endpoints the change reaches
- [pm-wrapped](https://github.com/yashkkapilesh/pm-wrapped): your year in product as eight bold story cards
- [pm-bench](https://github.com/yashkkapilesh/pm-bench): an open benchmark of LLMs on real PM work: 100 tasks across PRD critique, prioritisation, synthesis faithfulness, metric reasoning and requirement quality
- [product-sense-daily](https://github.com/yashkkapilesh/product-sense-daily): A daily product-sense puzzle for PMs
- [pm-interview-gym](https://github.com/yashkkapilesh/pm-interview-gym): mock PM interviews scored like a boxing judge
- [product-md](https://github.com/yashkkapilesh/product-md): product.md: an open standard for a /product/ folder (product, personas, metrics, strategy, decisions) that every agent and PM tool can read

If Interview Copilot helped your next interview, a star helps other PMs find it. Thank you!

## License

[MIT](LICENSE) © 2026 yashkkapilesh

Bundled fonts: [Schibsted Grotesk](src/assets/fonts/OFL-SchibstedGrotesk.txt) and [JetBrains Mono](src/assets/fonts/OFL-JetBrainsMono.txt), both under the SIL Open Font License 1.1. They ship inside the extension and are embedded in exported HTML and SVG files, so reports look the same offline.
