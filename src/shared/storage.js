// @ts-check
/**
 * chrome.storage helpers (extension pages only).
 *
 * Settings live in chrome.storage.local. API keys live in ONE place, chosen by
 * the user: chrome.storage.session (memory only, cleared when the browser
 * closes; the default) or chrome.storage.local (persisted unencrypted in the
 * Chrome profile). Keys are never synced and never logged.
 */
import { normalizeSettings } from '../lib/settings.js';

const SETTINGS_KEY = 'settings';
const KEYS_KEY = 'apiKeys';

/** @returns {Promise<import('../lib/settings.js').Settings>} */
export async function loadSettings() {
  const got = await chrome.storage.local.get(SETTINGS_KEY);
  return normalizeSettings(got[SETTINGS_KEY]);
}

/** @param {Partial<import('../lib/settings.js').Settings>} patch */
export async function saveSettings(patch) {
  const current = await loadSettings();
  const next = normalizeSettings({ ...current, ...patch });
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

/**
 * @param {'session' | 'local'} where
 */
function area(where) {
  return where === 'local' ? chrome.storage.local : chrome.storage.session;
}

/**
 * Read an API key from whichever area the user chose.
 * @param {'openai' | 'deepgram'} name
 * @param {'session' | 'local'} where
 * @returns {Promise<string>}
 */
export async function getKey(name, where) {
  const got = await area(where).get(KEYS_KEY);
  const keys = got[KEYS_KEY] && typeof got[KEYS_KEY] === 'object' ? got[KEYS_KEY] : {};
  return typeof keys[name] === 'string' ? keys[name] : '';
}

/**
 * Save keys to the chosen area and remove them from the other one.
 * @param {{ openai?: string, deepgram?: string }} keys
 * @param {'session' | 'local'} where
 */
export async function saveKeys(keys, where) {
  const clean = {
    openai: String(keys.openai || '').trim().slice(0, 300),
    deepgram: String(keys.deepgram || '').trim().slice(0, 300),
  };
  await area(where).set({ [KEYS_KEY]: clean });
  await area(where === 'local' ? 'session' : 'local').remove(KEYS_KEY);
}

/** Remove keys from both areas. */
export async function clearKeys() {
  await chrome.storage.local.remove(KEYS_KEY);
  await chrome.storage.session.remove(KEYS_KEY);
}
