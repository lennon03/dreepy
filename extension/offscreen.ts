// Offscreen document: Dreepy's audio chain (web/core/engine.ts) on each captured tab, one Engine per tab. The tab stream is the
// engine's source and it plays to the speakers (capture mutes the tab). The EQ level is computeLevel (shared/math.ts) from the
// user's settings and the system volume, which the volume helper (`Dreepy --volume-helper`) sends over a localhost WebSocket.
import { HELPER_PORT } from "../shared/helper";
import { globalActive, neutralLevel } from "../shared/global";
import { computeLevel, unreadSystemDb } from "../shared/math";
import { setEstimated } from "../shared/gear";
import type { Mode } from "../shared/mode";
import type { MathResult, ServerMessage, Settings, WindowsVolume } from "../shared/types";
import { Engine } from "../web/core/engine";
import type { Config, Status, ToBackground, ToOffscreen, ToPopup } from "./messages";

const NO_VOLUME: WindowsVolume = { available: false, db: 0, scalar: 0, muted: false, minDb: -60, maxDb: 0 };

const sessions = new Map<number, { engine: Engine; stream: MediaStream }>();
let settings: Settings;
let liveOn = false;
/** The page's mode (null: never pushed) and the web volume in dB (0 = 100%). */
let mode: Mode | null = null;
let webDb = 0;
let volume = NO_VOLUME;
let helperUp = false;
/** All system sound is really applying (the helper says so): the chain is neutral, or the EQ and the correction would be applied twice. */
let globalOn = false;
function setGlobal(on: boolean) {
  if (on === globalOn) return;
  globalOn = on;
  for (const s of sessions.values()) s.engine.setLiveCorrection(liveOn && !globalOn);
  updateAll();
}

const notify = (m: ToPopup) => { chrome.runtime.sendMessage(m).catch(() => {}); }; // the popup may be closed

/** What a tab's volume follows: the web volume (Web volume mode, or no readable system volume), else the system volume read by the helper. */
const webSource = (): boolean => mode === "web" || !(helperUp && volume.available);

// the settings as the web volume uses them: the gear is estimated (the system volume is not read), kept until the settings change
let estimatedOf: { src: Settings; out: Settings } | null = null;
function webSettings(): Settings {
  if (estimatedOf?.src !== settings) {
    const out = structuredClone(settings);
    if (!out.gear.estimated) setEstimated(out, true);
    estimatedOf = { src: settings, out };
  }
  return { ...estimatedOf.out, playerVolumeDb: globalOn ? 0 : webDb }; // Whole computer applying: the tab is left alone
}

/** What the engine uses now: the same as the app's `app.live` (store.svelte.ts), with the track's loudness estimated live. */
function levelFor(engine: Engine): MathResult {
  const web = webSource();
  const pct = Math.round(volume.scalar * 100);
  const r = computeLevel({
    settings: web ? webSettings() : settings, // the system source: the tab keeps its own volume (playerVolumeDb 0)
    windowsVolumeDb: web ? unreadSystemDb(webSettings()) : volume.db,
    track: engine.liveTrack(),
    sampleRate: engine.sampleRate,
    silent: !web && !volume.muted && pct > settings.volumeWarnPercent, // over the system volume warning: the sound is cut
  });
  return globalOn ? neutralLevel(r) : r;
}
const updateAll = () => { for (const s of sessions.values()) s.engine.update(levelFor(s.engine)); };

// ---------- The volume helper: retried slowly, only while a tab is captured ----------
let sock: WebSocket | null = null;
function connectHelper() {
  if (sock || !sessions.size) return;
  let s: WebSocket;
  try { s = new WebSocket(`ws://127.0.0.1:${HELPER_PORT}/ws`); } catch { return void setTimeout(connectHelper, 10_000); }
  sock = s;
  s.onmessage = (ev) => {
    let m: ServerMessage;
    try { m = JSON.parse(ev.data); } catch { return; }
    if (m.type === "global") return setGlobal(globalActive(m.status));
    if (m.type !== "windowsVolume") return;
    helperUp = true;
    volume = m.volume;
    updateAll();
  };
  s.onclose = () => {
    sock = null;
    setGlobal(false); // the helper is gone: back to the tab's own chain
    const seen = helperUp; // retry faster when it was running a moment ago
    if (seen) { helperUp = false; volume = NO_VOLUME; updateAll(); }
    setTimeout(connectHelper, seen ? 5_000 : 10_000);
  };
  s.onerror = () => { try { s.close(); } catch {} };
}

function stop(tabId: number, reason?: "ended") {
  const s = sessions.get(tabId);
  if (!s) return;
  sessions.delete(tabId);
  s.engine.close(); // also stops the stream's tracks
  if (reason) notify({ target: "popup", type: "ended", tabId });
  if (!sessions.size) idle();
}

/** Nothing captured any more: close the helper link and let the background close this page. */
function idle() {
  sock?.close();
  const m: ToBackground = { type: "offscreen-idle" };
  chrome.runtime.sendMessage(m).catch(() => {});
}

async function capture(tabId: number, streamId: string) {
  stop(tabId);
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: streamId } },
    video: false,
  } as unknown as MediaStreamConstraints);
  const engine = new Engine();
  engine.onLiveChange = () => engine.update(levelFor(engine));
  try {
    engine.start(levelFor(engine), stream); // silent until release()
    engine.applyDirect(levelFor(engine)); // the real sample rate is known now
    await engine.startLive(chrome.runtime.getURL("live-worklet.js"));
    engine.setLiveCorrection(liveOn && !globalOn);
    stream.getAudioTracks()[0]?.addEventListener("ended", () => stop(tabId, "ended")); // tab closed or capture revoked
    sessions.set(tabId, { engine, stream });
    engine.release(levelFor(engine));
    connectHelper();
  } catch (e) {
    engine.close();
    stream.getTracks().forEach((t) => t.stop());
    throw e;
  }
}

chrome.runtime.onMessage.addListener((msg: ToOffscreen | { target?: string }, _sender, reply) => {
  if (msg.target !== "offscreen") return;
  const m = msg as ToOffscreen;
  if (m.type === "capture") {
    settings = m.config.settings;
    liveOn = m.config.liveCorrection;
    mode = m.config.mode;
    webDb = m.config.webVolumeDb;
    capture(m.tabId, m.streamId).catch((e) => { notify({ target: "popup", type: "error", tabId: m.tabId, message: String(e?.message ?? e) }); if (!sessions.size) idle(); });
  } else if (m.type === "stop") stop(m.tabId);
  else if (m.type === "settings") { settings = m.settings; updateAll(); }
  else if (m.type === "mode") { mode = m.mode; updateAll(); }
  else if (m.type === "webVolume") { webDb = m.db; updateAll(); }
  else if (m.type === "live") { liveOn = m.on; for (const s of sessions.values()) s.engine.setLiveCorrection(m.on && !globalOn); }
  else if (m.type === "status") {
    const s = sessions.get(m.tabId);
    const r: Status = { readings: s?.engine.liveReadings() ?? null, volumeDb: helperUp && volume.available ? volume.db : null, source: webSource() ? "web" : "system", globalOn };
    reply(r);
  }
});

// The output device changed (headphones, DAC): make sure nothing is left suspended. Chrome moves a default-device context by itself.
navigator.mediaDevices.addEventListener("devicechange", () => { for (const s of sessions.values()) if (s.engine.ctx && s.engine.ctx.state !== "running") s.engine.ctx.resume().catch(() => {}); });
