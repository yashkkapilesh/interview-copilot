// @ts-check
/**
 * Service worker. Owns three jobs only:
 *  1. open the side panel when the toolbar icon is clicked,
 *  2. turn a "start" request into a tab-capture stream id and hand it to the
 *     offscreen document (which does the actual audio work),
 *  3. show / clear the red REC badge, and stop capture if the panel closes.
 * It never sees audio and never stores keys.
 */

const OFFSCREEN_PATH = 'src/offscreen/offscreen.html';

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
});
chrome.runtime.onStartup.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
});

async function hasOffscreen() {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [chrome.runtime.getURL(OFFSCREEN_PATH)],
  });
  return contexts.length > 0;
}

async function ensureOffscreen() {
  if (await hasOffscreen()) return;
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_PATH,
    reasons: [chrome.offscreen.Reason.USER_MEDIA],
    justification: 'Capture the meeting tab audio (kept audible) and, optionally, the microphone for live transcription.',
  });
}

/** @param {boolean} on */
async function setRecordingBadge(on) {
  await chrome.action.setBadgeText({ text: on ? 'REC' : '' });
  if (on) await chrome.action.setBadgeBackgroundColor({ color: '#dc2626' });
  await chrome.action.setTitle({ title: on ? 'Interview Copilot: recording and transcribing' : 'Open Interview Copilot' });
}

/**
 * @param {number} tabId
 * @param {Record<string, unknown>} config
 */
async function startCapture(tabId, config) {
  if (!Number.isInteger(tabId)) throw new Error('No meeting tab selected.');
  let streamId;
  try {
    streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
  } catch (e) {
    const msg = /** @type {Error} */ (e).message || String(e);
    if (/invoked|activeTab/i.test(msg)) {
      throw new Error('Chrome only allows capture after you click the Interview Copilot toolbar icon on the meeting tab. Click the icon on that tab, then press Start again.');
    }
    if (/active stream|already/i.test(msg)) throw new Error('This tab is already being captured. Stop the other capture first.');
    throw new Error(`Could not capture this tab: ${msg}`);
  }
  await ensureOffscreen();
  const res = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'start', streamId, config });
  if (!res?.ok) {
    await stopCapture();
    throw new Error(res?.error || 'The audio capture page did not start.');
  }
  await setRecordingBadge(true);
  return res;
}

async function stopCapture() {
  if (await hasOffscreen()) {
    try {
      await chrome.runtime.sendMessage({ target: 'offscreen', type: 'stop' });
    } catch {
      /* already gone */
    }
    await chrome.offscreen.closeDocument().catch(() => {});
  }
  await setRecordingBadge(false);
}

/**
 * @param {chrome.runtime.MessageSender} sender
 */
function fromOwnExtension(sender) {
  return sender.id === chrome.runtime.id && (!sender.url || sender.url.startsWith(chrome.runtime.getURL('')));
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.target !== 'background' || !fromOwnExtension(sender)) return false;
  /** @type {Promise<unknown>} */
  let work;
  if (msg.type === 'start-capture') work = startCapture(msg.tabId, msg.config || {});
  else if (msg.type === 'stop-capture' || msg.type === 'capture-ended') work = stopCapture().then(() => ({ ok: true }));
  else if (msg.type === 'capture-state') work = hasOffscreen().then((on) => ({ ok: true, recording: on }));
  else return false;
  work.then(
    (r) => sendResponse(r ?? { ok: true }),
    (e) => sendResponse({ ok: false, error: /** @type {Error} */ (e).message || String(e) }),
  );
  return true;
});

// Closing the side panel always stops recording: nothing keeps listening in the background.
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'panel' || !fromOwnExtension(port.sender || /** @type {any} */ ({}))) return;
  port.onDisconnect.addListener(() => {
    stopCapture().catch(() => {});
  });
});
