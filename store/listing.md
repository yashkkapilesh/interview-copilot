# Chrome Web Store listing

## Name
Interview Copilot

## Short description (max 132 characters)
A quiet co-pilot for customer and stakeholder interviews: live nudges, a coverage checklist and a post-call heatmap.

## Category
Productivity

## Long description

Interview Copilot sits in Chrome's side panel next to your Google Meet, Zoom (web) or Microsoft Teams (web) call and quietly helps you run a better customer or stakeholder interview.

While you talk it suggests, sparingly:
- "Ask why", when the participant says something worth digging into ("it's a nightmare", "we do it in a spreadsheet")
- "That was leading", "That sounded like a pitch", "Hypothetical, ask about the past instead"
- "Stacked questions, ask one at a time"
- "You haven't covered pricing yet", based on your own checklist
- A you-versus-them talk split, so you notice when you are doing most of the talking
- A live coverage heatmap of your checklist topics over time

A rate limiter keeps it quiet: by default at most four nudges in five minutes.

After the call you get a summary: score, talk ratio, follow-ups asked versus missed, the moments worth revisiting, and a coverage heatmap of your checklist topics over time. Export it as a self-contained HTML report, SVG heatmap, Markdown or JSON. The transcript is only included if you choose.

Checklist templates: customer discovery, stakeholder, churn/exit and usability tests, or your own topics with synonyms.

Transcription, your choice:
- Demo mode: replay a bundled sample interview, no key needed
- Paste or import a transcript (txt, VTT, SRT, JSON)
- No-key mode using Chrome's speech recognition on your microphone
- Bring your own key: OpenAI (chunked upload or Realtime) or Deepgram streaming

Privacy first:
- The nudge engine, checklist, summary and exports run entirely in your browser
- Audio goes only to the transcription provider you pick, with your own key
- Provider access is requested only when you choose that provider, and can be revoked
- Keys are kept in session-only storage by default
- A visible REC badge and banner whenever audio is captured, and a consent reminder before you start
- No accounts, no analytics, no tracking, no remote code
- Open source (MIT): https://github.com/yashkkapilesh/interview-copilot

Please tell participants you are recording and transcribing, and get their consent.

## Single purpose (for review)
Help an interviewer run a better live interview by transcribing the meeting tab they choose and showing coaching nudges and checklist coverage in the side panel.

## Permission justifications
- sidePanel: the whole user interface lives in Chrome's side panel.
- tabCapture: capture the audio of the meeting tab the user explicitly starts, for transcription.
- offscreen: an offscreen document records/streams the captured audio (and keeps it audible), because service workers cannot use media APIs.
- storage: save settings, and API keys in session storage (or local storage if the user opts in).
- activeTab: tab capture is only allowed on the tab where the user invoked the extension; also used to show which meeting platform the tab is.
- Optional host permissions (api.openai.com, api.deepgram.com): requested at runtime only if the user selects that transcription provider, to send audio to it with the user's own key.

## Remote code
No. All code is packaged with the extension.

## Data usage disclosure
- Collects: audio and text content of the meeting tab and microphone, only during a session the user starts, and only to transcribe it with the provider the user selects.
- Not sold, not used for anything unrelated to the single purpose, not used for creditworthiness or lending.
- The developer receives no data.
