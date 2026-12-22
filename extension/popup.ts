// Popup: power for the current tab, the active profile (read-only: everything is set in Dreepy), live numbers, the live-correction
// switch, and the volume helper (through the popup's own link to it, so it shows with the switch off too).
import { DEFAULT_PROFILE_NAME, PLAYER_MIN_DB } from "../shared/defaults";
import { HELPER_LAUNCH_URL } from "../shared/extension";
import { globalActive } from "../shared/global";
import type { Mode } from "../shared/mode";
import { dbToPos, posToDb } from "../shared/taper";
import type { WindowsVolume } from "../shared/types";
import { watchVolume } from "./helper-link";
import type { Status, ToBackground, ToOffscreen, ToPopup } from "./messages";
import { OWN_PAGE, isOwnPage } from "./own-pages";
import { KEYS, cleanWebVolume, loadLive, loadMode, loadSettings, loadWebVolume, saveLive, saveWebVolume } from "./settings";

const PWA = "https://dreepy-inky.vercel.app/settings/where";
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const READINGS = ["lufs", "short", "corr", "lim", "used"];

let tabId = -1;
let ownPage = false;
let timer: ReturnType<typeof setInterval> | null = null;

const db = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(1)} dB`;

function showMessage(text: string) {
  $("msg").hidden = !text;
  $("msg").textContent = text;
}

function setOn(on: boolean) {
  $<HTMLInputElement>("power").checked = on;
  $<HTMLInputElement>("power").disabled = ownPage && !on; // on already (the tab moved here): it can still be turned off
  $("powerHint").hidden = ownPage && !on;
  $("powerLabel").textContent = on ? "On for this tab" : "Off on this tab";
  $("powerHint").textContent = on ? "Your effects are applied to its sound." : "Turn on to improve this tab's sound.";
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

// What decides the rows: the mode the page pushed (null: never), the helper's volume, and whether Whole computer is applying.
let mode: Mode | null = null;
let vol: WindowsVolume | null = null;
let glob = false;
let webDb = 0;
let dragging = false;

const webText = (d: number) => (d <= PLAYER_MIN_DB ? "Muted" : `${Math.max(1, Math.round(dbToPos(d, PLAYER_MIN_DB, 0) * 100))}%`);
function showWeb() {
  const r = $<HTMLInputElement>("webVol"), pos = dbToPos(webDb, PLAYER_MIN_DB, 0);
  if (!dragging) r.value = String(Math.round(pos * 1000));
  r.style.setProperty("--part", `${pos * 100}%`);
  r.setAttribute("aria-valuetext", webText(webDb));
  $("webText").textContent = webText(webDb);
}
/** The tab follows its own volume where the system volume is not followed (mode "web"), and when no system volume is read; then there is no System volume row. */
function render() {
  const web = mode === "web" || !vol?.available;
  $("webRow").hidden = !web || glob; // Whole computer applying: this tab is left alone
  $("globalNote").hidden = !glob;
  $("sysRow").hidden = web;
  showWeb();
}

let saveT: ReturnType<typeof setTimeout> | null = null;
/** Live while dragging (the engine ramps), saved to storage at most every 50 ms. */
function onWebInput() {
  dragging = true;
  webDb = cleanWebVolume(posToDb(+$<HTMLInputElement>("webVol").value / 1000, PLAYER_MIN_DB, 0));
  showWeb();
  const m: ToOffscreen = { target: "offscreen", type: "webVolume", db: webDb };
  chrome.runtime.sendMessage(m).catch(() => {});
  if (!saveT) saveT = setTimeout(() => { saveT = null; saveWebVolume(webDb); }, 50);
}

function showHelper() {
  let updates = 0;
  watchVolume((v) => {
    vol = v;
    render();
    $("start").hidden = v !== null;
    $("helper").textContent = !v ? "Not running. With it the boost follows your volume keys." : v.available ? "Connected" : "Connected, but it cannot read this output.";
    $("sysvol").textContent = v?.available ? `${Math.round(v.scalar * 100)}%${v.muted ? ", muted" : ""}` : "-";
    $("helperLog").textContent = v ? `Helper: ${db(v.db)}, update ${++updates} at ${new Date().toLocaleTimeString()}` : "No answer on 127.0.0.1:4478.";
  }, 3000, (status) => { glob = globalActive(status); render(); });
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
  ownPage = isOwnPage(tab?.url);
  const s = await loadSettings();
  $("profile").textContent = s?.profiles.find((p) => p.id === s.profileId)?.name ?? DEFAULT_PROFILE_NAME;
  $("synced").hidden = s !== null;
  mode = await loadMode();
  webDb = await loadWebVolume();
  const range = $<HTMLInputElement>("webVol");
  range.oninput = onWebInput;
  range.onchange = () => { dragging = false; };
  render();
  // the page pushed another mode, or the web volume was set elsewhere (the website)
  chrome.storage.onChanged.addListener((c) => {
    if (c[KEYS.mode]) { mode = (c[KEYS.mode].newValue as Mode) ?? null; render(); }
    if (c[KEYS.webVolume] && !dragging) { webDb = cleanWebVolume(c[KEYS.webVolume].newValue); render(); }
  });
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
  else if (ownPage) showMessage(OWN_PAGE);
}

chrome.runtime.onMessage.addListener((msg: ToPopup | { target?: string }) => {
  if (msg.target !== "popup") return;
  const m = msg as ToPopup;
  if (m.tabId !== tabId) return;
  if (m.type === "ended") setOn(false);
  else if (m.type === "error") { setOn(false); showMessage(m.message); }
});

init();
