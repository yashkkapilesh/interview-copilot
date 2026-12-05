---
name: interview-copilot
description: Audit a saved customer, stakeholder, churn or usability interview transcript for interviewing habits (leading, hypothetical, pitching, closed and stacked questions, talk ratio, missed follow-ups) and checklist coverage, with a deterministic score and a topics-by-time coverage heatmap. Use when someone shares an interview transcript (.txt, .vtt, .srt, .json, or pasted) and asks "how did my interview go", "audit this interview", "what follow-ups did I miss", "did I cover pricing", "interview feedback", "coverage heatmap", or wants to check an interview before trusting its synthesis.
---

# Interview Copilot: offline transcript audit

Grade **how the interview was run**, not the people in it. The numbers come from a deterministic
CLI (same rules as the Interview Copilot Chrome extension), and you add coaching commentary on top.

## 1. Get the transcript

- Accept `.txt` ("Name: text", optional `[mm:ss]` timestamps), Otter exports, WebVTT (Zoom, Teams,
  Meet), SRT or JSON (`[{"speaker","text","start"}]`). If pasted, save it to a temporary file.
- Ask who the interviewer is if the speaker labels don't make it obvious.
- Pick a template: `discovery` (default), `stakeholder`, `churn`, `usability`, or write a topics file
  (`Topic: keyword, synonym` per line) if the user has their own interview guide.
- If the transcript contains personal data the user may share onward, add `--redact --names "A,B"`.

## 2. Run the deterministic analysis (always do this first)

```bash
npx --yes interview-copilot TRANSCRIPT --interviewer "NAME" --template discovery --format json
# or from a clone:  node bin/interview-copilot-cli.mjs TRANSCRIPT -i "NAME" -f json
```

Useful extras: `--format md` (shareable summary), `--out-dir reports/` (HTML report, heatmap SVG, share
card, Markdown, JSON), `--topics topics.txt`, `--include-transcript` (only if the user wants it in the
export). The CLI is offline; nothing is sent anywhere. Report the score, talk ratio and coverage
exactly as the CLI prints them; never invent or adjust numbers.

## 3. Write the commentary

Use the JSON (`score`, `band`, `talkRatioPct`, `coveragePct`, `counts`, `issues`, `coverage`,
`followUps`, `heatmap`) and produce:

```
## Interview score: 36/100 (Needs work) · talk ratio 35% · coverage 88%
One-sentence verdict on how much of this interview's evidence can be trusted.

### Worst 3 moments -> rewrites
| Time | What was said (exact quote) | Why it hurts | Better question |

### Missed follow-ups
For each `missed-follow-up` issue: the participant's exact words, and the follow-up you would ask.

### Coverage
Covered vs missed topics; read the heatmap (front-loaded? a topic only touched in the last minutes?).
What to ask in a follow-up email or the next interview.

### Evidence to trust vs discount
Facts about past behaviour vs compliments, opinions and future promises ("I'd probably use it").

### One habit to fix next time
```

## Rules

- Quote the transcript exactly; never paraphrase a question you are grading.
- Coach the interview, never mock the person. Be specific and kind.
- The rules are heuristics. If a flag is clearly a false positive in context (for example a
  usability task prompt, or a logistics yes/no question), say so instead of repeating it.
- If it was a sales call or a usability test rather than a discovery interview, say so and adapt
  (use `--template usability` for moderated tests).

## Fallback if the CLI is not available

If Node >= 20 / npx is unavailable, apply the same rules by hand and say the numbers are estimates:

1. Split turns into interviewer (I) and participant (P); talk ratio = I words / all words (target < 30%).
2. Flag interviewer questions, one primary kind each, in this priority:
   **pitch** ("would you use/pay/buy", "what do you think of our", "we're building a"),
   **leading** ("don't you", "wouldn't", "..., right?", "surely", "I assume", "how frustrating"),
   **hypothetical** ("would you", "if we built", "imagine", "in the future", "how likely"),
   **closed** (starts with do/is/are/can/...; ignore logistics and "anything else?").
   Also **stacked** (2+ real questions in one turn) and **monologue** (90+ words).
3. Participant signals: emotion (nightmare, furious, frustrated, drives me crazy), workaround
   (spreadsheet, manually, hack), pain, cost/time numbers, a specific story ("last week"), absolutes
   (always/never). If the interviewer's next real turn has no why / tell me more / walk me through /
   what happened / echo of their word, it is a **missed follow-up**.
4. Coverage: mark each checklist topic covered if any synonym appears; note when.
5. Score = 100 minus capped penalties: talk ratio -1 per point over 30 (max 25); leading -6 (max 24);
   pitch -6 (max 18); hypothetical -3 (max 12); stacked -2 (max 8); closed -1 beyond 3 (max 8);
   monologue -2 (max 6); missed follow-up -4 (max 16); coverage -15 x share uncovered.
