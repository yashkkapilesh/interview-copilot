// @ts-check
/**
 * Side panel controller: setup -> live session -> summary.
 * The nudge engine runs here; audio work happens in the offscreen document.
 */
import { InterviewEngine, analyzeTurns } from '../lib/engine/engine.js';
import { TEMPLATES } from '../lib/engine/templates.js';
import { KIND_LABELS } from '../lib/engine/rules.js';
import { parseTranscript } from '../lib/transcript/parse.js';
import { buildSummary, buildHeatmap } from '../lib/report/summary.js';
import { toHtml, toMarkdown, toJson, heatmapSvg, shareCardSvg, heatmapModel, keyFigures, MOMENT_GROUPS } from '../lib/report/export.js';
import { finding, context } from '../lib/report/design.js';
import { PROVIDERS, getProvider } from '../lib/providers/registry.js';
import { createReplay } from '../lib/providers/demo.js';
import { WebSpeechTranscriber, getSpeechRecognition } from '../lib/providers/webspeech.js';
import { engineOptionsFromSettings, resolveTopics, detectMeetingPlatform } from '../lib/settings.js';
import { redactTurns } from '../lib/util/redact.js';
import { formatClock, MAX_INPUT_CHARS } from '../lib/util/text.js';
import { loadSettings, saveSettings, getKey } from '../shared/storage.js';
import { $, h, download, toBase64 } from '../shared/dom.js';

/** @typedef {import('../lib/engine/engine.js').Detection} Detection */

/** @type {import('../lib/settings.js').Settings} */
let settings;
/** @type {InterviewEngine | null} */
let engine = null;
/** @type {{ mode: string, startMs: number, speed: number, maxClock: number, timer: any, replay: { stop: () => void } | null, speech: WebSpeechTranscriber | null } | null} */
let session = null;
/** @type {ReturnType<typeof buildSummary> | null} */
let lastSummary = null;
/** @type {import('../lib/transcript/parse.js').Turn[]} */
let lastTurns = [];
/** @type {'interviewer' | 'participant'} */
let speechRole = 'interviewer';

// Keep a port open: if the panel closes, the service worker stops any capture.
function connectPort() {
  const port = chrome.runtime.connect({ name: 'panel' });
  port.onDisconnect.addListener(() => setTimeout(connectPort, 500));
}

/** @param {string} msg */
function showError(msg) {
  const box = $('errorBox');
  box.textContent = msg;
  box.hidden = !msg;
  if (msg) box.scrollIntoView({ block: 'center' });
}

/**
 * @param {'idle' | 'recording' | 'demo' | 'done'} state
 * @param {string} text
 */
function setStatus(state, text) {
  const pill = $('statusPill');
  pill.className = `pill ${state}`;
  $('statusText').textContent = text;
}

/** @param {'setup' | 'live' | 'summary'} view */
function showView(view) {
  $('setupView').hidden = view !== 'setup';
  $('liveView').hidden = view !== 'live';
  $('summaryView').hidden = view !== 'summary';
}

function fillSelects() {
  const modeSel = /** @type {HTMLSelectElement} */ ($('modeSel'));
  modeSel.replaceChildren(...PROVIDERS.map((p) => h('option', { text: p.label, attrs: { value: p.id } })));
  modeSel.value = settings.provider;
  const tplSel = /** @type {HTMLSelectElement} */ ($('templateSel'));
  const opts = TEMPLATES.map((t) => h('option', { text: t.label, attrs: { value: t.id } }));
  opts.push(h('option', { text: 'Custom topics (from Settings)', attrs: { value: '__custom' } }));
  tplSel.replaceChildren(...opts);
  tplSel.value = settings.useCustomTopics ? '__custom' : settings.template;
}

async function refreshSetup() {
  const p = getProvider(settings.provider) || PROVIDERS[0];
  $('modeInfo').textContent = `Sends: ${p.sends}`;
  $('pasteBox').hidden = p.id !== 'paste';
  const audio = p.audio !== 'none';
  $('consentBanner').hidden = !audio;
  const topics = resolveTopics(settings);
  $('topicsInfo').textContent = `${topics.length} topics: ${topics.map((t) => t.label).join(', ')}`;
  const start = /** @type {HTMLButtonElement} */ ($('startBtn'));
  start.textContent = p.id === 'paste' ? 'Analyse transcript' : p.id === 'demo' ? 'Start demo' : 'Start listening';
  const hint = $('platformHint');
  hint.textContent = '';
  if (p.audio === 'tab+mic') {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const platform = detectMeetingPlatform(tab?.url);
      hint.textContent = platform
        ? `Ready to capture this ${platform} tab.`
        : 'Open your Google Meet, Zoom (web) or Teams (web) tab and click the toolbar icon there before starting.';
    } catch {
      /* no tab info */
    }
  } else if (p.id === 'webspeech' && !getSpeechRecognition()) {
    hint.textContent = 'This browser does not expose the Web Speech API.';
  }
  updateStartEnabled();
}

function updateStartEnabled() {
  const p = getProvider(settings.provider);
  const needsConsent = p && p.audio !== 'none';
  const ok = !needsConsent || /** @type {HTMLInputElement} */ ($('consentChk')).checked;
  /** @type {HTMLButtonElement} */ ($('startBtn')).disabled = !ok;
}

/* ---------- live rendering ---------- */

/** @param {Detection} d */
function showNudge(d) {
  const card = $('nudgeCard');
  card.className = `nudge sev-${d.severity}`;
  void card.offsetWidth; // restart the arrival animation
  card.classList.add('fresh');
  $('nudgeKind').replaceChildren(h('span', { text: KIND_LABELS[d.kind] || d.kind }), h('span', { cls: 'when', text: formatClock(d.at) }));
  $('nudgeMsg').textContent = d.message;
  $('nudgeTip').textContent = d.tip;
  const li = h('li', {}, [h('span', { cls: 'clock', text: formatClock(d.at) }), h('span', { cls: 'kind', text: KIND_LABELS[d.kind] || d.kind }), ` ${d.message}`]);
  $('nudgeLog').prepend(li);
}

/**
 * Coverage heatmap as a DOM table (same model as the exported report).
 * @param {ReturnType<typeof heatmapModel>} m
 * @param {{ live?: boolean }} [opts]
 * @returns {HTMLElement}
 */
function heatTable(m, opts = {}) {
  const n = m.cols.length;
  const head = h('tr', {}, [
    h('th', { cls: 'topic', text: 'Topic', attrs: { scope: 'col' } }),
    ...m.cols.map((c, i) => h('th', { text: opts.live && i === n - 1 ? 'now' : `${c.split('–')[0]}′`, attrs: { scope: 'col', title: `minutes ${c}` } })),
    h('th', { cls: 'num', text: 'Hits', attrs: { scope: 'col' } }),
  ]);
  const rows = m.rows.map((r) => {
    const missed = !r.covered && !opts.live;
    const cells = missed
      ? [h('td', { cls: 'gap', text: 'Never came up', attrs: { colspan: String(n) } })]
      : r.cells.map((c, i) => h('td', { cls: `c l${c.level}`, text: c.v ? String(c.v) : '', attrs: { title: `${r.label}, minutes ${m.cols[i]}: ${c.v} hit${c.v === 1 ? '' : 's'}` } }));
    return h('tr', { cls: missed ? 'miss' : r.covered ? '' : 'pending' }, [
      h('th', { text: r.label, attrs: { scope: 'row' } }),
      ...cells,
      h('td', { cls: 'num', text: String(r.total) }),
    ]);
  });
  const table = h('table', { cls: 'heat' }, [
    h('caption', { cls: 'sr', text: `Keyword hits per topic in ${m.segMin}-minute blocks` }),
    h('thead', {}, [head]),
    h('tbody', {}, rows),
  ]);
  return table;
}

/** @param {ReturnType<InterviewEngine['snapshot']>} snap */
function liveModel(snap) {
  return heatmapModel(/** @type {any} */ ({ heatmap: buildHeatmap(snap, { segments: 5 }), coverage: snap.coverage, issues: [] }));
}

function renderLive() {
  if (!engine) return;
  const snap = engine.snapshot();
  const pct = Math.round(snap.talkRatio * 100);
  $('ratioText').textContent = `${pct}%`;
  const anyWords = Object.values(snap.words).some((n) => n > 0);
  $('themText').textContent = `${anyWords ? 100 - pct : 0}%`;
  $('gaugeFill').style.width = `${Math.min(100, pct)}%`;
  $('gaugeMax').style.left = `${Math.round(snap.talkRatioTarget * 100)}%`;
  const max = Math.round(snap.talkRatioMax * 100);
  const note = $('talkNote');
  const over = pct > max;
  note.className = `talk-note${over ? ' over' : ''}`;
  note.textContent = over ? `You are above ${max}%. Let them talk.` : `Target: you under ${Math.round(snap.talkRatioTarget * 100)}%`;
  const covered = snap.coverage.filter((c) => c.covered).length;
  $('coverageText').textContent = `${covered} of ${snap.coverage.length} topics`;
  $('liveHeat').replaceChildren(heatTable(liveModel(snap), { live: true }));
  $('elapsed').textContent = formatClock(snap.elapsedSec);
  $('nudgeCount').textContent = String(snap.nudges.length);
}

/**
 * @param {{ speaker: string, role: string, text: string, start: number }} t
 */
function appendTranscript(t) {
  const list = $('transcriptList');
  list.append(h('li', { cls: t.role }, [h('span', { cls: 'clock', text: formatClock(t.start) }), h('b', { text: t.speaker }), `: ${t.text}`]));
  while (list.children.length > 300) list.firstElementChild?.remove();
}

/** @param {Detection[]} nudges */
function handleNudges(nudges) {
  for (const n of nudges) showNudge(n);
  renderLive();
}

/** Seconds since the session started on the session's clock. */
function clockNow() {
  if (!session) return 0;
  return Math.min(session.maxClock, ((Date.now() - session.startMs) / 1000) * session.speed);
}

/**
 * Live segment from a transcriber (epoch ms timestamps).
 * @param {{ role: string, speaker: string, text: string, startMs: number, endMs: number }} seg
 */
function onLiveSegment(seg) {
  if (!engine || !session) return;
  const start = Math.max(0, (seg.startMs - session.startMs) / 1000);
  const end = Math.max(start, (seg.endMs - session.startMs) / 1000);
  const role = seg.role === 'interviewer' ? 'interviewer' : 'participant';
  const t = { speaker: String(seg.speaker).slice(0, 40), role, text: String(seg.text).slice(0, 5000), start, end };
  appendTranscript(t);
  handleNudges(engine.addSegment(/** @type {any} */ (t)));
}

/* ---------- session lifecycle ---------- */

/** @param {string} mode */
function beginSession(mode) {
  engine = new InterviewEngine(engineOptionsFromSettings(settings));
  session = { mode, startMs: Date.now(), speed: mode === 'demo' ? settings.demoSpeed : 1, maxClock: Infinity, timer: null, replay: null, speech: null };
  $('nudgeLog').replaceChildren();
  $('transcriptList').replaceChildren();
  const card = $('nudgeCard');
  card.className = 'nudge quiet';
  $('nudgeKind').textContent = 'Listening';
  $('nudgeMsg').textContent = 'Nothing to flag yet.';
  $('nudgeTip').textContent = 'Nudges appear here, one at a time, only when they matter.';
  $('speakerToggle').hidden = mode !== 'webspeech';
  $('exampleNote').hidden = mode !== 'demo';
  $('exampleNote').textContent = `Example: a bundled discovery interview, replayed at ${settings.demoSpeed}x. Nothing leaves this browser.`;
  session.timer = setInterval(() => {
    if (engine) handleNudges(engine.tick(clockNow()));
  }, 1000);
  showView('live');
  renderLive();
}

async function startDemo() {
  const res = await fetch(chrome.runtime.getURL('src/data/sample-interview.txt'));
  const turns = parseTranscript(await res.text(), { interviewer: 'Priya' });
  beginSession('demo');
  setStatus('demo', 'Example');
  $('recIndicator').hidden = true;
  const s = /** @type {NonNullable<typeof session>} */ (session);
  s.maxClock = turns.length ? turns[turns.length - 1].end : 0;
  s.replay = createReplay(turns, {
    speed: settings.demoSpeed,
    onTurn: (t) => {
      if (!engine) return;
      appendTranscript(t);
      handleNudges(engine.addSegment(t));
    },
    onDone: () => {
      setTimeout(() => stopSession(), 1000);
    },
  });
}

function analysePaste() {
  const text = /** @type {HTMLTextAreaElement} */ ($('pasteText')).value;
  if (!text.trim()) throw new Error('Paste a transcript or choose a file first.');
  const interviewer = /** @type {HTMLInputElement} */ ($('interviewerName')).value.trim() || undefined;
  const turns = parseTranscript(text, { interviewer });
  if (!turns.length) throw new Error('No speaker turns found. Use lines like "Name: text", or a VTT/SRT/JSON export.');
  const snap = analyzeTurns(turns, engineOptionsFromSettings(settings));
  showSummary(snap, 'Imported transcript');
}

async function startWebSpeech() {
  beginSession('webspeech');
  const s = /** @type {NonNullable<typeof session>} */ (session);
  s.speech = new WebSpeechTranscriber({
    language: settings.language,
    onDevice: settings.webSpeechOnDevice,
    getSpeaker: () => ({ role: speechRole, speaker: speechRole === 'interviewer' ? 'You' : 'Participant' }),
    onSegment: onLiveSegment,
    onError: showError,
  });
  await s.speech.start();
  setStatus('recording', 'Listening');
  $('recIndicator').hidden = false;
  $('recText').textContent = 'Microphone is being transcribed by Chrome speech recognition';
}

async function startCapture() {
  const p = /** @type {import('../lib/providers/registry.js').ProviderInfo} */ (getProvider(settings.provider));
  // Request host access for this provider only (must happen in the click gesture).
  const granted = await chrome.permissions.request({ origins: p.hosts });
  if (!granted) throw new Error(`Access to ${p.hosts.join(', ')} is needed to send audio to the provider you chose.`);
  const apiKey = p.key ? await getKey(p.key, settings.keyStorage) : '';
  if (p.key && !apiKey) throw new Error(`Add your ${p.key === 'openai' ? 'OpenAI' : 'Deepgram'} API key in Settings first.`);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error('No active tab to capture.');
  beginSession(p.id);
  const res = await chrome.runtime.sendMessage({
    target: 'background',
    type: 'start-capture',
    tabId: tab.id,
    config: {
      provider: p.id,
      apiKey,
      openaiModel: settings.openaiModel,
      openaiRealtimeModel: settings.openaiRealtimeModel,
      deepgramModel: settings.deepgramModel,
      language: settings.language,
      chunkSec: settings.chunkSec,
      captureMic: settings.captureMic,
    },
  });
  if (!res?.ok) {
    abortSession();
    throw new Error(res?.error || 'Capture failed to start.');
  }
  const what = res.sources?.includes('mic') ? 'tab audio + your mic' : 'tab audio';
  const providerName = p.id === 'deepgram' ? 'Deepgram' : 'OpenAI';
  setStatus('recording', 'Recording');
  $('recIndicator').hidden = false;
  $('recText').textContent = `Recording ${what}, transcribing with ${providerName}`;
}

function clearTimers() {
  if (!session) return;
  clearInterval(session.timer);
  session.replay?.stop();
  session.speech?.stop();
}

function abortSession() {
  clearTimers();
  session = null;
  engine = null;
  setStatus('idle', 'Ready');
  showView('setup');
}

async function stopSession() {
  if (!session || !engine) return;
  const mode = session.mode;
  clearTimers();
  const p = getProvider(mode);
  if (p && p.runsIn === 'offscreen') await chrome.runtime.sendMessage({ target: 'background', type: 'stop-capture' }).catch(() => {});
  engine.end(mode === 'demo' ? undefined : clockNow());
  const snap = engine.snapshot();
  session = null;
  engine = null;
  $('recIndicator').hidden = true;
  showSummary(snap, mode === 'demo' ? 'Demo: customer discovery interview' : 'Live interview');
}

/**
 * @param {ReturnType<InterviewEngine['snapshot']>} snap
 * @param {string} title
 */
function showSummary(snap, title) {
  const date = new Date().toISOString().slice(0, 16).replace('T', ' ');
  lastTurns = snap.turns;
  lastSummary = buildSummary(snap, { title, generatedAt: date });
  const s = lastSummary;
  $('sumTitle').textContent = s.title;
  $('sumFinding').textContent = finding(s);
  $('sumContext').textContent = context(s);
  const figs = keyFigures(s).slice(0, 4);
  $('sumFigs').replaceChildren(...figs.map((f, i) => h('div', { cls: i === 0 ? 'hero' : '' }, [h('dt', { text: f.label }), h('dd', { text: f.value })])));
  const m = heatmapModel(s);
  $('sumHeatMeta').textContent = `${m.segMin}-minute blocks`;
  $('heatmapBox').replaceChildren(heatTable(m));
  $('sumRatio').textContent = `${s.talkRatioPct}%`;
  $('sumThem').textContent = `${100 - s.talkRatioPct}%`;
  $('sumYou').style.width = `${Math.min(100, s.talkRatioPct)}%`;
  const groups = MOMENT_GROUPS.map((g) => ({ ...g, items: s.issues.filter((d) => g.kinds.includes(d.kind)) })).filter((g) => g.items.length);
  $('issuesList').replaceChildren(
    ...(groups.length
      ? groups.map((g, gi) =>
          h('details', { cls: 'group', attrs: gi === 0 ? { open: '' } : {} }, [
            h('summary', {}, [g.title, h('span', { cls: 'count', text: String(g.items.length) })]),
            h('ol', { cls: 'moments' }, g.items.map((d) => h('li', {}, [
              h('span', { cls: 'clock', text: d.clock }),
              h('div', {}, [h('span', { cls: 'kind', text: d.label }), h('q', { text: d.quote }), h('p', { cls: 'fix', text: d.tip })]),
            ]))),
          ]))
      : [h('p', { cls: 'empty', text: 'Nothing to revisit. No leading, pitching or hypothetical questions, and every signal got a follow-up.' })]),
  );
  setStatus('done', 'Summary');
  showView('summary');
  window.scrollTo(0, 0);
}

/** @type {{ sans?: string, mono?: string } | undefined} */
let fontsB64;
/** Bundled fonts as base64, embedded only in exported files. */
async function exportFonts() {
  if (fontsB64) return fontsB64;
  /** @param {string} name */
  const load = async (name) => {
    try {
      const res = await fetch(chrome.runtime.getURL(`src/assets/fonts/${name}`));
      return toBase64(new Uint8Array(await res.arrayBuffer()));
    } catch {
      return undefined;
    }
  };
  fontsB64 = { sans: await load('schibsted-grotesk.woff2'), mono: await load('jetbrains-mono.woff2') };
  return fontsB64;
}

/** @param {string} kind */
async function exportAs(kind) {
  if (!lastSummary) return;
  const fonts = kind === 'html' || kind === 'svg' || kind === 'card' ? await exportFonts() : undefined;
  const include = /** @type {HTMLInputElement} */ ($('incTranscript')).checked;
  const redact = /** @type {HTMLInputElement} */ ($('redactChk')).checked;
  const s = redact ? { ...lastSummary, turns: redactTurns(/** @type {any} */ (lastTurns)) } : lastSummary;
  const stamp = new Date().toISOString().slice(0, 10);
  const base = `interview-${stamp}`;
  if (kind === 'html') download(`${base}.html`, toHtml(s, { includeTranscript: include, fonts }), 'text/html');
  else if (kind === 'svg') download(`${base}-heatmap.svg`, heatmapSvg(s, { fonts }), 'image/svg+xml');
  else if (kind === 'card') download(`${base}-card.svg`, shareCardSvg(s, { fonts }), 'image/svg+xml');
  else if (kind === 'md') download(`${base}.md`, toMarkdown(s, { includeTranscript: include }), 'text/markdown');
  else if (kind === 'json') download(`${base}.json`, toJson(s, { includeTranscript: include }), 'application/json');
}

/* ---------- wiring ---------- */

async function onStart() {
  showError('');
  const btn = /** @type {HTMLButtonElement} */ ($('startBtn'));
  btn.disabled = true;
  try {
    if (settings.provider === 'demo') await startDemo();
    else if (settings.provider === 'paste') analysePaste();
    else if (settings.provider === 'webspeech') await startWebSpeech();
    else await startCapture();
  } catch (e) {
    showError(/** @type {Error} */ (e).message || String(e));
    if (session) abortSession();
  } finally {
    updateStartEnabled();
  }
}

/** @param {'interviewer' | 'participant'} role */
function setSpeechRole(role) {
  speechRole = role;
  $('meBtn').classList.toggle('active', role === 'interviewer');
  $('themBtn').classList.toggle('active', role === 'participant');
  $('meBtn').setAttribute('aria-pressed', String(role === 'interviewer'));
  $('themBtn').setAttribute('aria-pressed', String(role === 'participant'));
}

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || msg.target !== 'panel' || sender.id !== chrome.runtime.id) return false;
  if (msg.type === 'segment' && msg.segment) onLiveSegment(msg.segment);
  else if (msg.type === 'capture-error') showError(String(msg.message || 'Capture error'));
  else if (msg.type === 'capture-ended') {
    showError(String(msg.reason || 'Capture ended.'));
    stopSession();
  }
  return false;
});

async function init() {
  settings = await loadSettings();
  connectPort();
  fillSelects();
  await refreshSetup();
  $('modeSel').addEventListener('change', async (e) => {
    settings = await saveSettings({ provider: /** @type {HTMLSelectElement} */ (e.target).value });
    await refreshSetup();
  });
  $('templateSel').addEventListener('change', async (e) => {
    const v = /** @type {HTMLSelectElement} */ (e.target).value;
    settings = await saveSettings(v === '__custom' ? { useCustomTopics: true } : { useCustomTopics: false, template: v });
    await refreshSetup();
  });
  $('consentChk').addEventListener('change', updateStartEnabled);
  $('startBtn').addEventListener('click', onStart);
  $('stopBtn').addEventListener('click', () => stopSession());
  $('newBtn').addEventListener('click', async () => {
    showError('');
    setStatus('idle', 'Ready');
    showView('setup');
    await refreshSetup();
  });
  $('settingsBtn').addEventListener('click', () => chrome.runtime.openOptionsPage());
  $('meBtn').addEventListener('click', () => setSpeechRole('interviewer'));
  $('themBtn').addEventListener('click', () => setSpeechRole('participant'));
  document.addEventListener('keydown', (e) => {
    if (!session || session.mode !== 'webspeech' || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.key === 'm' || e.key === 'M') setSpeechRole('interviewer');
    if (e.key === 't' || e.key === 'T') setSpeechRole('participant');
  });
  $('fileInput').addEventListener('change', async (e) => {
    const file = /** @type {HTMLInputElement} */ (e.target).files?.[0];
    if (!file) return;
    if (file.size > MAX_INPUT_CHARS) {
      showError('That file is too large (max 5 MB).');
      return;
    }
    /** @type {HTMLTextAreaElement} */ ($('pasteText')).value = await file.text();
  });
  for (const b of document.querySelectorAll('[data-export]')) {
    b.addEventListener('click', () => {
      exportAs(/** @type {HTMLElement} */ (b).dataset.export || 'html').catch((e) => showError(String(e?.message || e)));
    });
  }
  chrome.storage.onChanged.addListener(async (changes, areaName) => {
    if (areaName === 'local' && changes.settings && !session) {
      settings = await loadSettings();
      fillSelects();
      await refreshSetup();
    }
  });
}

init().catch((e) => showError(/** @type {Error} */ (e).message || String(e)));
