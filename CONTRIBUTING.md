# Contributing to interview-copilot

Thanks for helping interviewers ask better questions. Contributions of rules, templates, transcript
formats, providers, translations and bug reports are all welcome.

## Dev setup

```bash
git clone https://github.com/yashkkapilesh/interview-copilot.git
cd interview-copilot
node --version            # >= 20, no npm install needed (zero dependencies)
npm test                  # node --test
npm run lint              # syntax, banned patterns, manifest + CSP checks
npm run demo              # CLI on the bundled interview
```

Load the extension: `chrome://extensions` > Developer mode > **Load unpacked** > this folder. After
editing, click the reload icon on the extension card and reopen the side panel.

Other scripts: `npm run examples` (regenerate `examples/output/`), `npm run icons` (regenerate PNG icons
from the shapes in `scripts/gen-icons.mjs`), `npm run package` (store zip in `dist/`).

## Principles

- **Deterministic core.** Rules are regex and word lists. No randomness, no wall-clock reads in the
  engine, no network in `src/lib/engine`, `src/lib/report` or the CLI.
- **Quiet by default.** A new live nudge must earn its place. Prefer recording a detection for the
  summary and gating the live nudge (`nudgeWhen`).
- **Coach the interview, not the person.** Messages are short, specific and constructive.
- **No runtime dependencies, no remote code, no CDNs.** Plain ESM with JSDoc types.

## Add or tune a rule

1. Question-level rules live in `src/lib/engine/rules.js` (`QUESTION_RULES`, in priority order). Add
   `patterns`, optional `exceptions`, an optional `nudgeWhen` gate, a short `message` and a `tip`.
2. Participant signals (`PARTICIPANT_SIGNALS`) and follow-up markers (`FOLLOW_UP_MARKERS`) are in the
   same file.
3. Add positive **and** negative cases to `tests/rules.test.mjs`. False positives are worse than misses
   in a live tool.
4. If it affects the score, update `SCORING` in `src/lib/report/summary.js` and the README table.
5. Run `npm run examples` and check the diff in `examples/output/` makes sense.

## Add a coverage template

Add an entry to `TEMPLATES` in `src/lib/engine/templates.js` (6-10 topics, each with synonyms that
people actually say). Avoid very short or ambiguous keywords ("pay" matches "payables"). Add a test.

## Add a transcript format

Extend `src/lib/transcript/parse.js` (and `detectFormat`) and add a test in `tests/parse.test.mjs`.

## Add a transcription provider

See [docs/providers.md](docs/providers.md#adding-a-provider). Inject network objects so the provider
can be tested with fakes, and write a plain-language `sends` statement for the privacy table.

## Pull requests

- Keep PRs focused; include tests; `npm run lint && npm test` must pass.
- Do not add permissions to `manifest.json` without discussing it in an issue first.
- Never commit real interview transcripts or API keys. Use fictional examples.

By contributing you agree that your contributions are licensed under the MIT License and that you
follow our [Code of Conduct](CODE_OF_CONDUCT.md).
