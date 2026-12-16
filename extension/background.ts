// Service worker: the popup asks it to start a capture (it gets the one-time stream id and makes sure the offscreen
// document exists); the offscreen document tells it when no capture is left, so the document can close.
import type { ToBackground, ToOffscreen } from "./messages";
import { loadSettings, withDefaults } from "./settings";

async function ensureOffscreen() {
  const open = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT] });
  if (open.length) return;
  await chrome.offscreen.createDocument({
    url: "offscreen.html",
    reasons: [chrome.offscreen.Reason.USER_MEDIA, chrome.offscreen.Reason.AUDIO_PLAYBACK],
    justification: "Real-time adaptive equal-loudness processing of the captured tab audio",
  });
}

async function start(tabId: number) {
  const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
  await ensureOffscreen();
  const msg: ToOffscreen = { target: "offscreen", type: "capture", tabId, streamId, config: withDefaults(await loadSettings()) };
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
