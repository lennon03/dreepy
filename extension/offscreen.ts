// Offscreen document: one AudioContext per captured tab. tab stream -> worklet (adaptive EQ + limiter) -> speakers,
// so the tab stays audible. Settings arrive from the popup / service worker; telemetry goes to the popup.
import { isoEqTable, type IsoEqTable, type LoudnessConfig } from "../shared/loudness";
import type { Telemetry, ToBackground, ToOffscreen, ToPopup, ToWorklet } from "./messages";

interface Session { ctx: AudioContext; stream: MediaStream; node: AudioWorkletNode }
const sessions = new Map<number, Session>();
let config: LoudnessConfig | null = null;

// The fitted EQ table (71 fits) is built once per reference level / topology / treble guard.
const tables = new Map<string, IsoEqTable>();
function tableFor(c: LoudnessConfig): IsoEqTable {
  const key = `${c.referencePhon}|${c.eqTopology}|${c.trebleGuardMode}`;
  let t = tables.get(key);
  if (!t) {
    const topology = c.eqTopology === "parametric-iso-fitted-6band" ? "iso-fitted-6band" : "musical-3band";
    t = isoEqTable(c.referencePhon, topology, c.trebleGuardMode);
    tables.clear(); // keep only the latest
    tables.set(key, t);
  }
  return t;
}

const notify = (m: ToPopup) => { chrome.runtime.sendMessage(m).catch(() => {}); }; // the popup may be closed

function sendConfig(node: AudioWorkletNode) {
  if (!config) return;
  const m: ToWorklet = { type: "config", config, table: tableFor(config) };
  node.port.postMessage(m);
}

function stop(tabId: number, reason?: "ended") {
  const s = sessions.get(tabId);
  if (!s) return;
  sessions.delete(tabId);
  s.stream.getTracks().forEach((t) => t.stop());
  s.node.disconnect();
  s.ctx.close().catch(() => {});
  if (reason) notify({ target: "popup", type: "ended", tabId });
  if (!sessions.size) { const m: ToBackground = { type: "offscreen-idle" }; chrome.runtime.sendMessage(m).catch(() => {}); }
}

async function capture(tabId: number, streamId: string) {
  stop(tabId);
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: streamId } },
    video: false,
  } as unknown as MediaStreamConstraints);
  const ctx = new AudioContext({ latencyHint: "playback" });
  try {
    await ctx.audioWorklet.addModule(chrome.runtime.getURL("worklet.js"));
    const node = new AudioWorkletNode(ctx, "adaptive-eq", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: "explicit" });
    node.port.onmessage = (e: MessageEvent<Telemetry>) => notify({ target: "popup", type: "telemetry", tabId, t: e.data });
    sendConfig(node);
    ctx.createMediaStreamSource(stream).connect(node);
    node.connect(ctx.destination); // pass-through: capture mutes the tab, this plays it back
    stream.getAudioTracks()[0]?.addEventListener("ended", () => stop(tabId, "ended")); // tab closed or capture revoked
    sessions.set(tabId, { ctx, stream, node });
    await ctx.resume();
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop());
    ctx.close().catch(() => {});
    throw e;
  }
}

chrome.runtime.onMessage.addListener((msg: ToOffscreen | { target?: string }) => {
  if (msg.target !== "offscreen") return;
  const m = msg as ToOffscreen;
  if (m.type === "capture") {
    config = m.config;
    capture(m.tabId, m.streamId).catch((e) => { notify({ target: "popup", type: "error", tabId: m.tabId, message: String(e?.message ?? e) }); if (!sessions.size) stop(m.tabId); });
  } else if (m.type === "stop") stop(m.tabId);
  else if (m.type === "config") {
    config = m.config;
    for (const s of sessions.values()) sendConfig(s.node);
  }
});

// The output device changed (headphones, DAC): make sure nothing is left suspended. Chrome moves a default-device context by itself.
navigator.mediaDevices.addEventListener("devicechange", () => { for (const s of sessions.values()) if (s.ctx.state !== "running") s.ctx.resume().catch(() => {}); });
