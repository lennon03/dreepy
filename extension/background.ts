// Service worker. The popup asks it to start a capture (it gets the one-time stream id and makes sure the offscreen
// document exists). The PWA pushes the settings here (kept in chrome.storage, passed on to the offscreen document), asks for the
// extension's state, and reaches the volume helper through a port. The offscreen document tells it when no capture is left.
import { GLOBAL_PATHS, VOLUME_PORT, type BridgeMessage, type BridgeRequest, type ExtensionRequest, type ExtensionStatus, type PushSettings } from "../shared/extension";
import { DEFAULT_SETTINGS } from "../shared/defaults";
import { HELPER_PWA_ORIGINS } from "../shared/helper";
import { globalCall, helperStatus, setAutostart, setVolume, watchVolume } from "./helper-link";
import type { ToBackground, ToOffscreen } from "./messages";
import { OWN_PAGE, isOwnPage } from "./own-pages";
import { isMode } from "../shared/mode";
import { cleanSettings, cleanWebVolume, loadLive, loadMode, loadSettings, loadWebVolume, saveLive, saveMode, saveSettings, saveWebVolume } from "./settings";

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
  if (isOwnPage((await chrome.tabs.get(tabId)).url)) throw new Error(OWN_PAGE);
  const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
  await ensureOffscreen();
  const msg: ToOffscreen = {
    target: "offscreen", type: "capture", tabId, streamId,
    config: { settings: (await loadSettings()) ?? structuredClone(DEFAULT_SETTINGS), liveCorrection: await loadLive(), mode: await loadMode(), webVolumeDb: await loadWebVolume() },
  };
  await chrome.runtime.sendMessage(msg);
}

/** To the offscreen document; without one nothing is running. */
const toOffscreen = (m: ToOffscreen) => chrome.runtime.sendMessage(m).catch(() => {});

chrome.runtime.onMessage.addListener((msg: ToBackground | { target?: string }, _sender, reply) => {
  if ("target" in msg) return; // for another context
  const m = msg as ToBackground;
  if (m.type === "start") {
    start(m.tabId).then(() => reply({ ok: true }), (e) => reply({ ok: false, error: String(e?.message ?? e) }));
    return true; // async reply
  }
  if (m.type === "offscreen-idle") chrome.offscreen.closeDocument().catch(() => {});
});

async function status(): Promise<ExtensionStatus> {
  const captured = await chrome.tabCapture.getCapturedTabs().catch(() => []);
  return { ok: true, version: chrome.runtime.getManifest().version, liveCorrection: await loadLive(), webVolumeDb: await loadWebVolume(), tabs: captured.filter((c) => c.status === "active").length };
}

// From the PWA (externally_connectable in the manifest only lets Dreepy's pages in).
chrome.runtime.onMessageExternal.addListener((msg: PushSettings | ExtensionRequest, _sender, reply) => {
  if (msg?.type === "status") { status().then(reply); return true; }
  if (msg?.type === "live") {
    const on = msg.on === true;
    saveLive(on).then(() => { toOffscreen({ target: "offscreen", type: "live", on }); return status(); }).then(reply);
    return true;
  }
  if (msg?.type === "webVolume") {
    const db = cleanWebVolume(msg.db);
    saveWebVolume(db).then(() => { toOffscreen({ target: "offscreen", type: "webVolume", db }); return status(); }).then(reply);
    return true;
  }
  const settings = msg?.type === "settings" ? cleanSettings(msg.settings) : null;
  if (!settings) return reply({ ok: false });
  const mode = isMode(msg.mode) ? msg.mode : null;
  saveSettings(settings).then(() => mode && saveMode(mode)).then(() => {
    toOffscreen({ target: "offscreen", type: "settings", settings });
    if (mode) toOffscreen({ target: "offscreen", type: "mode", mode });
    reply({ ok: true });
  });
  return true;
});

// The volume bridge: the PWA reads and sets the system volume through here. Only the PWA's own origin (not every localhost page
// that externally_connectable lets in): it can change how loud the computer is.
chrome.runtime.onConnectExternal.addListener((port) => {
  if (port.name !== VOLUME_PORT || !HELPER_PWA_ORIGINS.includes(port.sender?.origin ?? "")) return port.disconnect();
  const send = (m: BridgeMessage) => { try { port.postMessage(m); } catch { /* gone */ } };
  const close = watchVolume((volume) => send(volume ? { type: "windowsVolume", volume } : { type: "helper", up: false }), 3000, (status) => send({ type: "global", status }));
  port.onDisconnect.addListener(close);
  port.onMessage.addListener((m: BridgeRequest) => {
    if (m.type === "set") setVolume(m.body).then((ok) => send({ type: "reply", id: m.id, ok }));
    else if (m.type === "status") helperStatus().then((s) => send({ type: "reply", id: m.id, ok: !!s, status: s ?? undefined }));
    else if (m.type === "global") {
      if (!GLOBAL_PATHS.includes(m.path) || (m.method !== "GET" && m.method !== "PUT")) return send({ type: "reply", id: m.id, ok: false, http: 400 });
      globalCall(m.method, m.path, m.body).then((r) => send({ type: "reply", id: m.id, ok: r.http >= 200 && r.http < 300, http: r.http, data: r.data }));
    } else if (m.type === "autostart") setAutostart(m.on === true).then((ok) => send({ type: "reply", id: m.id, ok }));
  });
});
