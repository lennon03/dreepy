// Popup: power for the current tab, live numbers, the main sliders. Settings are saved in chrome.storage.local and
// sent to the running capture as they change.
import { LIVE_PRESETS, type LoudnessConfig } from "../shared/loudness";
import type { Settings, Telemetry, ToBackground, ToOffscreen, ToPopup } from "./messages";
import { loadSettings, saveSettings, withDefaults } from "./settings";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const SLIDERS = ["compensationStrength", "listeningOffsetDb", "maxBassBoostDb"] as const;
const FORMAT: Record<(typeof SLIDERS)[number], (v: number) => string> = {
  compensationStrength: (v) => `${Math.round(v * 100)} %`,
  listeningOffsetDb: (v) => `${v > 0 ? "+" : ""}${v} dB`,
  maxBassBoostDb: (v) => `+${v} dB`,
};

let tabId = -1;
let settings: Settings = {};
let on = false;

const db = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(1)}`;

function showMessage(text: string) {
  $("msg").hidden = !text;
  $("msg").textContent = text;
}

function setOn(v: boolean) {
  on = v;
  $<HTMLInputElement>("power").checked = v;
  $("powerLabel").textContent = v ? "On" : "Off";
  if (!v) for (const id of ["lufs", "phon", "tilt", "lim", "gains"]) $(id).textContent = "-";
}

function showTelemetry(t: Telemetry) {
  $("lufs").textContent = t.lufs > -99 ? `${t.lufs.toFixed(1)} LUFS` : "-";
  $("phon").textContent = t.phon ? `${t.phon.toFixed(1)} phon` : "-";
  $("tilt").textContent = `${db(t.bassToMidDb)} dB, bass x${t.bassScale.toFixed(2)}`;
  $("lim").textContent = `${t.limiterDb.toFixed(1)} dB`;
  $("gains").textContent = t.gainsDb.map(db).join("  ");
  $("held").hidden = !t.held;
}

function showControls() {
  const c = withDefaults(settings);
  for (const k of SLIDERS) {
    $<HTMLInputElement>(k).value = String(c[k]);
    $(`o-${k}`).textContent = FORMAT[k](c[k]);
  }
  $<HTMLInputElement>("spectralTiltEnabled").checked = c.spectralTiltEnabled;
}

async function changed() {
  showControls();
  await saveSettings(settings);
  if (on) { const m: ToOffscreen = { target: "offscreen", type: "config", config: withDefaults(settings) as LoudnessConfig }; chrome.runtime.sendMessage(m).catch(() => {}); }
}

async function toggle() {
  showMessage("");
  if (!$<HTMLInputElement>("power").checked) {
    const m: ToOffscreen = { target: "offscreen", type: "stop", tabId };
    chrome.runtime.sendMessage(m).catch(() => {});
    return setOn(false);
  }
  const m: ToBackground = { type: "start", tabId };
  const r = (await chrome.runtime.sendMessage(m).catch((e) => ({ ok: false, error: String(e) }))) as { ok: boolean; error?: string } | undefined;
  if (r?.ok) setOn(true);
  else { setOn(false); showMessage(r?.error ?? "Could not capture this tab."); }
}

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab?.id ?? -1;
  settings = await loadSettings();
  showControls();
  const preset = $<HTMLSelectElement>("preset");
  preset.append(new Option("Custom / defaults", ""));
  for (const [id, p] of Object.entries(LIVE_PRESETS)) preset.append(new Option(p.name, id));
  preset.onchange = () => { settings = preset.value ? { ...LIVE_PRESETS[preset.value].patch } : {}; changed(); };
  for (const k of SLIDERS) $<HTMLInputElement>(k).oninput = (e) => { settings = { ...settings, [k]: Number((e.target as HTMLInputElement).value) }; changed(); };
  $<HTMLInputElement>("spectralTiltEnabled").onchange = (e) => { settings = { ...settings, spectralTiltEnabled: (e.target as HTMLInputElement).checked }; changed(); };
  $<HTMLInputElement>("power").onchange = toggle;

  const captured = await chrome.tabCapture.getCapturedTabs().catch(() => []);
  setOn(captured.some((c) => c.tabId === tabId && c.status === "active"));
  if (tabId < 0) showMessage("No active tab.");
}

chrome.runtime.onMessage.addListener((msg: ToPopup | { target?: string }) => {
  if (msg.target !== "popup") return;
  const m = msg as ToPopup;
  if (m.tabId !== tabId) return;
  if (m.type === "telemetry") showTelemetry(m.t);
  else if (m.type === "ended") setOn(false);
  else if (m.type === "error") { setOn(false); showMessage(m.message); }
});

init();
