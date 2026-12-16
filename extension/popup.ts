// Popup: power for the current tab, the active profile (read-only: everything is set in Dreepy), live numbers, the live-correction
// switch, and the volume helper (through the popup's own link to it, so it shows with the switch off too).
import { DEFAULT_PROFILE_NAME } from "../shared/defaults";
import { HELPER_LAUNCH_URL } from "../shared/extension";
import { watchVolume } from "./helper-link";
import type { Status, ToBackground, ToOffscreen, ToPopup } from "./messages";
import { loadLive, loadSettings, saveLive } from "./settings";

const PWA = "https://dreepy-inky.vercel.app/#extension";
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const READINGS = ["lufs", "short", "corr", "lim", "used"];

let tabId = -1;
let timer: ReturnType<typeof setInterval> | null = null;

const db = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(1)} dB`;

function showMessage(text: string) {
  $("msg").hidden = !text;
  $("msg").textContent = text;
}

function setOn(on: boolean) {
  $<HTMLInputElement>("power").checked = on;
  $("powerLabel").textContent = on ? "On this tab" : "Off";
  if (timer) { clearInterval(timer); timer = null; }
  if (on) { timer = setInterval(poll, 250); poll(); }
  else { for (const id of READINGS) $(id).textContent = "-"; $("held").hidden = true; }
}

async function poll() {
  const m: ToOffscreen = { target: "offscreen", type: "status", tabId };
  const st = (await chrome.runtime.sendMessage(m).catch(() => undefined)) as Status | undefined;
  const r = st?.readings;
  if (!st || !r) return;
  $("used").textContent = st.volumeDb === null ? "none (counts as 0 dB)" : db(st.volumeDb);
  $("lufs").textContent = r.lufs > -99 ? `${r.lufs.toFixed(1)} LUFS` : "-";
  $("short").textContent = r.shortLufs > -99 ? `${r.shortLufs.toFixed(1)} LUFS` : "-";
  $("corr").textContent = r.on ? db(r.correctionDb) : "off";
  $("lim").textContent = r.on ? db(r.limiterDb) : "-";
  $("held").hidden = !r.held;
}

function showHelper() {
  let updates = 0;
  watchVolume((v) => {
    $("start").hidden = v !== null;
    $("helper").textContent = !v ? "The volume helper is not running." : v.available ? "Read by the volume helper" : "The helper cannot read this output.";
    $("sysvol").textContent = v?.available ? `${Math.round(v.scalar * 100)}%${v.muted ? ", muted" : ""}` : "-";
    $("helperLog").textContent = v ? `Helper: ${db(v.db)}, update ${++updates} at ${new Date().toLocaleTimeString()}` : "No answer on 127.0.0.1:4478.";
  });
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
  showHelper();
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab?.id ?? -1;
  const s = await loadSettings();
  $("profile").textContent = s?.profiles.find((p) => p.id === s.profileId)?.name ?? DEFAULT_PROFILE_NAME;
  $("synced").hidden = s !== null;
  const live = $<HTMLInputElement>("liveCorrection");
  live.checked = await loadLive();
  live.onchange = () => {
    saveLive(live.checked);
    const m: ToOffscreen = { target: "offscreen", type: "live", on: live.checked };
    chrome.runtime.sendMessage(m).catch(() => {});
  };
  $("open").onclick = () => { chrome.tabs.create({ url: PWA }); };
  // the current tab is sent to the helper's own address: Chrome asks once, starts it and leaves the page as it is
  $("start").onclick = () => { chrome.tabs.update({ url: HELPER_LAUNCH_URL }); };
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
