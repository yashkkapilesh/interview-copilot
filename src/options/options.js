// @ts-check
/**
 * Settings page: provider, keys (session or local storage), host permission
 * requests, microphone grant, coverage topics and nudge tuning.
 */
import { PROVIDERS, getProvider } from '../lib/providers/registry.js';
import { TEMPLATES, getTemplate } from '../lib/engine/templates.js';
import { topicsToText, parseTopicsText } from '../lib/engine/coverage.js';
import { loadSettings, saveSettings, getKey, saveKeys, clearKeys } from '../shared/storage.js';
import { $, h } from '../shared/dom.js';

/** @param {string} id */
const input = (id) => /** @type {HTMLInputElement} */ ($(id));

const TEXT_FIELDS = ['openaiModel', 'openaiRealtimeModel', 'deepgramModel', 'language', 'customTopicsText'];
const NUM_FIELDS = ['chunkSec', 'coverageReminderMin', 'plannedDurationMin', 'talkRatioMaxPct', 'demoSpeed'];
const BOOL_FIELDS = ['captureMic', 'webSpeechOnDevice', 'useCustomTopics'];

async function refreshHostStatus() {
  const p = getProvider(/** @type {HTMLSelectElement} */ ($('provider')).value);
  $('providerSends').textContent = p ? p.sends : '';
  const hosts = p?.hosts || [];
  /** @type {HTMLButtonElement} */ ($('grantHosts')).disabled = !hosts.length;
  if (!hosts.length) {
    $('hostStatus').textContent = 'No network access needed for this mode.';
    return;
  }
  const has = await chrome.permissions.contains({ origins: hosts });
  $('hostStatus').textContent = has ? `Allowed: ${hosts.join(', ')}` : `Not yet allowed: ${hosts.join(', ')}`;
}

async function refreshMicStatus() {
  try {
    const st = await navigator.permissions.query({ name: /** @type {PermissionName} */ ('microphone') });
    $('micStatus').textContent = st.state === 'granted' ? 'Microphone allowed.' : st.state === 'denied' ? 'Microphone blocked. Allow it in Chrome site settings for this extension.' : 'Not yet allowed.';
  } catch {
    $('micStatus').textContent = '';
  }
}

async function load() {
  const s = await loadSettings();
  const provider = /** @type {HTMLSelectElement} */ ($('provider'));
  provider.replaceChildren(...PROVIDERS.map((p) => h('option', { text: p.label, attrs: { value: p.id } })));
  provider.value = s.provider;
  const tpl = /** @type {HTMLSelectElement} */ ($('template'));
  tpl.replaceChildren(...TEMPLATES.map((t) => h('option', { text: `${t.label}: ${t.description}`, attrs: { value: t.id } })));
  tpl.value = s.template;
  /** @type {HTMLSelectElement} */ ($('quietness')).value = s.quietness;
  const rec = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (s));
  for (const f of TEXT_FIELDS) input(f).value = String(rec[f] ?? '');
  for (const f of NUM_FIELDS) input(f).value = String(rec[f] ?? '');
  for (const f of BOOL_FIELDS) input(f).checked = Boolean(rec[f]);
  for (const r of document.querySelectorAll('input[name="keyStorage"]')) {
    const radio = /** @type {HTMLInputElement} */ (r);
    radio.checked = radio.value === s.keyStorage;
  }
  input('openaiKey').value = await getKey('openai', s.keyStorage);
  input('deepgramKey').value = await getKey('deepgram', s.keyStorage);
  const tbody = $('privacyTable');
  tbody.replaceChildren(...PROVIDERS.map((p) => h('tr', {}, [h('td', { text: p.label }), h('td', { text: p.sends })])));
  await refreshHostStatus();
  await refreshMicStatus();
}

async function save() {
  /** @type {Record<string, unknown>} */
  const patch = {
    provider: /** @type {HTMLSelectElement} */ ($('provider')).value,
    template: /** @type {HTMLSelectElement} */ ($('template')).value,
    quietness: /** @type {HTMLSelectElement} */ ($('quietness')).value,
  };
  for (const f of TEXT_FIELDS) patch[f] = input(f).value.trim();
  for (const f of NUM_FIELDS) patch[f] = Number(input(f).value);
  for (const f of BOOL_FIELDS) patch[f] = input(f).checked;
  const checked = /** @type {HTMLInputElement | null} */ (document.querySelector('input[name="keyStorage"]:checked'));
  patch.keyStorage = checked?.value === 'local' ? 'local' : 'session';
  if (patch.useCustomTopics && !parseTopicsText(String(patch.customTopicsText)).length) {
    $('saved').textContent = 'Add at least one custom topic, or untick "Use my own topics".';
    return;
  }
  const s = await saveSettings(/** @type {any} */ (patch));
  await saveKeys({ openai: input('openaiKey').value, deepgram: input('deepgramKey').value }, s.keyStorage);
  $('saved').textContent = `Saved. Keys kept in ${s.keyStorage === 'local' ? 'chrome.storage.local (this device)' : 'chrome.storage.session (until Chrome closes)'}.`;
}

$('provider').addEventListener('change', refreshHostStatus);
$('grantHosts').addEventListener('click', async () => {
  const p = getProvider(/** @type {HTMLSelectElement} */ ($('provider')).value);
  if (p?.hosts.length) await chrome.permissions.request({ origins: p.hosts });
  await refreshHostStatus();
});
$('revokeHosts').addEventListener('click', async () => {
  const all = [...new Set(PROVIDERS.flatMap((p) => p.hosts))];
  await chrome.permissions.remove({ origins: all });
  await refreshHostStatus();
});
$('grantMic').addEventListener('click', async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
  } catch {
    /* status below explains */
  }
  await refreshMicStatus();
});
$('copyTemplate').addEventListener('click', () => {
  const t = getTemplate(/** @type {HTMLSelectElement} */ ($('template')).value);
  if (t) input('customTopicsText').value = topicsToText(t.topics);
});
$('clearKeys').addEventListener('click', async () => {
  await clearKeys();
  input('openaiKey').value = '';
  input('deepgramKey').value = '';
  $('saved').textContent = 'Stored keys deleted.';
});
$('save').addEventListener('click', () => save().catch((e) => ($('saved').textContent = String(e.message || e))));

load();
