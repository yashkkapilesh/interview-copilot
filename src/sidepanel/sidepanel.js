// @ts-check
/**
 * Side panel controller: setup -> live session -> summary.
 * The nudge engine runs here; audio work happens in the offscreen document.
 */
import { InterviewEngine, analyzeTurns } from '../lib/engine/engine.js';
import { TEMPLATES } from '../lib/engine/templates.js';
import { KIND_LABELS } from '../lib/engine/rules.js';
import { parseTranscript } from '../lib/transcript/parse.js';
import { buildSummary } from '../lib/report/summary.js';
import { toHtml, toMarkdown, toJson, heatmapSvg, shareCardSvg } from '../lib/report/export.js';
import { PROVIDERS, getProvider } from '../lib/providers/registry.js';
import { createReplay } from '../lib/providers/demo.js';
import { WebSpeechTranscriber, getSpeechRecognition } from '../lib/providers/webspeech.js';
import { engineOptionsFromSettings, resolveTopics, detectMeetingPlatform } from '../lib/settings.js';
import { redactTurns } from '../lib/util/redact.js';
import { formatClock, MAX_INPUT_CHARS } from '../lib/util/text.js';
import { loadSettings, saveSettings, getKey } from '../shared/storage.js';
import { $, h, svgNode, download } from '../shared/dom.js';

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
  $('nudgeMsg').textContent = d.message;
  $('nudgeTip').textContent = d.tip;
  const li = h('li', {}, [h('span', { cls: 'clock', text: formatClock(d.at) }), h('span', { cls: 'kind', text: KIND_LABELS[d.kind] || d.kind }), ` ${d.message}`]);
  $('nudgeLog').prepend(li);
}

function renderLive() {
  if (!engine) return;
  const snap = engine.snapshot();
  const pct = Math.round(snap.talkRatio * 100);
  $('ratioText').textContent = `${pct}%`;
  const fill = $('gaugeFill');
  fill.style.width = `${Math.min(100, pct)}%`;
  fill.className = `gauge-fill${pct > snap.talkRatioMax * 100 ? ' bad' : pct > snap.talkRatioTarget * 100 ? ' warn' : ''}`;
  $('gaugeMax').style.left = `${Math.round(snap.talkRatioMax * 100)}%`;
  $('coverageText').textContent = `${Math.round(snap.coveragePct * 100)}%`;
  $('coverageChips').replaceChildren(...snap.coverage.map((c) => h('li', { cls: c.covered ? 'covered' : '', text: c.label, attrs: { title: c.keywords.join(', ') } })));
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
  $('nudgeMsg').textContent = 'Listening quietly. Nudges appear here.';
  $('nudgeTip').textContent = '';
  $('speakerToggle').hidden = mode !== 'webspeech';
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
  setStatus('demo', `Demo replay at ${settings.demoSpeed}x`);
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
  setStatus('recording', 'Listening (mic, browser speech)');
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
  setStatus('recording', `REC: ${what}`);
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
  setStatus('idle', 'Idle');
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
  $('sumScore').textContent = String(s.score);
  $('sumBand').textContent = `score · ${s.band}`;
  $('sumRatio').textContent = `${s.talkRatioPct}%`;
  $('sumCoverage').textContent = `${s.coveragePct}%`;
  $('sumFollow').textContent = `${s.followUps.asked}/${s.followUps.asked + s.followUps.missed}`;
  const kinds = ['leading', 'pitch', 'hypothetical', 'closed', 'stacked', 'monologue', 'missed-follow-up'];
  $('sumCounts').textContent = `${kinds.map((k) => `${s.counts[k] || 0} ${(KIND_LABELS[k] || k).toLowerCase()}`).join(' · ')} · ${s.nudgesShown} live nudges · ${s.duration}`;
  $('heatmapBox').replaceChildren(svgNode(heatmapSvg(s)));
  $('issuesList').replaceChildren(
    ...(s.issues.length
      ? s.issues.map((d) => h('li', {}, [h('span', { cls: 'clock', text: d.clock }), h('span', { cls: 'kind', text: d.label }), h('q', { text: d.quote }), h('div', { cls: 'hint', text: d.tip })]))
      : [h('li', { text: 'No issues detected. Nice work.' })]),
  );
  setStatus('done', 'Summary ready');
  showView('summary');
}

/** @param {string} kind */
function exportAs(kind) {
  if (!lastSummary) return;
  const include = /** @type {HTMLInputElement} */ ($('incTranscript')).checked;
  const redact = /** @type {HTMLInputElement} */ ($('redactChk')).checked;
  const s = redact ? { ...lastSummary, turns: redactTurns(/** @type {any} */ (lastTurns)) } : lastSummary;
  const stamp = new Date().toISOString().slice(0, 10);
  const base = `interview-${stamp}`;
  if (kind === 'html') download(`${base}.html`, toHtml(s, { includeTranscript: include }), 'text/html');
  else if (kind === 'svg') download(`${base}-heatmap.svg`, heatmapSvg(s), 'image/svg+xml');
  else if (kind === 'card') download(`${base}-card.svg`, shareCardSvg(s), 'image/svg+xml');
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
    setStatus('idle', 'Idle');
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
    b.addEventListener('click', () => exportAs(/** @type {HTMLElement} */ (b).dataset.export || 'html'));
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
