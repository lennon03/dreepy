// Popup: power for the current tab, the active profile (read-only: it is changed in Dreepy), live numbers, the live-correction switch.
import { DEFAULT_PROFILE_NAME } from "../shared/defaults";
import type { Status, ToBackground, ToOffscreen, ToPopup } from "./messages";
import { loadLive, loadSettings, saveLive } from "./settings";

const PWA = "https://dreepy-inky.vercel.app/";
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const READINGS = ["lufs", "corr", "lim"];

let tabId = -1;
let on = false;
let timer: ReturnType<typeof setInterval> | null = null;

const db = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(1)} dB`;

function showMessage(text: string) {
  $("msg").hidden = !text;
  $("msg").textContent = text;
}

function setOn(v: boolean) {
  on = v;
  $<HTMLInputElement>("power").checked = v;
  $("powerLabel").textContent = v ? "On" : "Off";
  if (timer) { clearInterval(timer); timer = null; }
  if (v) { timer = setInterval(poll, 250); poll(); }
  else { for (const id of [...READINGS, "helper"]) $(id).textContent = "-"; $("held").hidden = true; }
}

async function poll() {
  const m: ToOffscreen = { target: "offscreen", type: "status", tabId };
  const st = (await chrome.runtime.sendMessage(m).catch(() => undefined)) as Status | undefined;
  if (!st) return;
  $("helper").textContent = st.helper ? "running" : "not running";
  const r = st.readings;
  if (!r) return;
  $("lufs").textContent = r.lufs > -99 ? `${r.lufs.toFixed(1)} LUFS` : "-";
  $("corr").textContent = r.on ? db(r.correctionDb) : "off";
  $("lim").textContent = r.on ? db(r.limiterDb) : "-";
  $("held").hidden = !r.held;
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
  const s = await loadSettings();
  $("profile").textContent = s ? (s.profiles.find((p) => p.id === s.profileId)?.name ?? DEFAULT_PROFILE_NAME) : `${DEFAULT_PROFILE_NAME} (not synced: open Dreepy)`;
  const live = $<HTMLInputElement>("liveCorrection");
  live.checked = await loadLive();
  live.onchange = () => {
    saveLive(live.checked);
    const m: ToOffscreen = { target: "offscreen", type: "live", on: live.checked };
    chrome.runtime.sendMessage(m).catch(() => {});
  };
  $("open").onclick = () => { chrome.tabs.create({ url: PWA }); }; // the page has no address for its settings
  $<HTMLInputElement>("power").onchange = toggle;

  const captured = await chrome.tabCapture.getCapturedTabs().catch(() => []);
  setOn(captured.some((c) => c.tabId === tabId && c.status === "active"));
  if (tabId < 0) showMessage("No active tab.");
}

chrome.runtime.onMessage.addListener((msg: ToPopup | { target?: string }) => {
  if (msg.target !== "popup") return;
  const m = msg as ToPopup;
  if (m.tabId !== tabId) return;
  if (m.type === "ended") setOn(false);
  else if (m.type === "error") { setOn(false); showMessage(m.message); }
});

init();
