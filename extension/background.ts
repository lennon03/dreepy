// Service worker: the popup asks it to start a capture (it gets the one-time stream id and makes sure the offscreen
// document exists); the PWA pushes the settings here (kept in chrome.storage, passed on to the offscreen document);
// the offscreen document tells it when no capture is left, so the document can close.
import type { PushSettings } from "../shared/extension";
import { DEFAULT_SETTINGS } from "../shared/defaults";
import type { ToBackground, ToOffscreen } from "./messages";
import { cleanSettings, loadLive, loadSettings, saveSettings } from "./settings";

async function ensureOffscreen() {
  const open = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT] });
  if (open.length) return;
  await chrome.offscreen.createDocument({
    url: "offscreen.html",
    reasons: [chrome.offscreen.Reason.USER_MEDIA, chrome.offscreen.Reason.AUDIO_PLAYBACK],
    justification: "Dreepy's audio chain (EQ) on the captured tab audio, and the system volume from the volume helper",
  });
}

async function start(tabId: number) {
  const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
  await ensureOffscreen();
  const msg: ToOffscreen = {
    target: "offscreen", type: "capture", tabId, streamId,
    config: { settings: (await loadSettings()) ?? structuredClone(DEFAULT_SETTINGS), liveCorrection: await loadLive() },
  };
  await chrome.runtime.sendMessage(msg);
}

chrome.runtime.onMessage.addListener((msg: ToBackground | { target?: string }, _sender, reply) => {
  if ("target" in msg) return; // for another context
  const m = msg as ToBackground;
  if (m.type === "start") {
    start(m.tabId).then(() => reply({ ok: true }), (e) => reply({ ok: false, error: String(e?.message ?? e) }));
    return true; // async reply
  }
  if (m.type === "offscreen-idle") chrome.offscreen.closeDocument().catch(() => {});
});

// From the PWA (externally_connectable in the manifest only lets Dreepy's pages in).
chrome.runtime.onMessageExternal.addListener((msg: PushSettings, _sender, reply) => {
  const settings = msg?.type === "settings" ? cleanSettings(msg.settings) : null;
  if (!settings) return reply({ ok: false });
  saveSettings(settings).then(() => {
    const m: ToOffscreen = { target: "offscreen", type: "settings", settings };
    chrome.runtime.sendMessage(m).catch(() => {}); // no offscreen document = nothing running
    reply({ ok: true });
  });
  return true;
});
