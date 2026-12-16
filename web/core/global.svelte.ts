// All system sound (docs/next/GLOBAL.md), the page's side: the helper's status (pushed, and asked for), the switches, and the table
// built from the settings (shared/global.ts buildGlobalTable) which is pushed when the settings change and when the helper (re)connects.
// Both versions use this: the backend decides whether the call goes to the app's server, the extension or the helper.
import { buildGlobalTable, globalActive, type GlobalReply, type GlobalStatus } from "../../shared/global";
import type { Settings } from "../../shared/types";
import { backend } from "./backend";
import { modeState } from "./mode.svelte";

/** `status` null: no helper (or it is gone). `old`: a helper without global mode. `tableProblem`: why no table could be sent. */
export const globalMode = $state({
  status: null as GlobalStatus | null,
  old: false,
  error: null as string | null,
  tableProblem: null as string | null,
});

/** The player's chain (and a captured tab's) is neutral while this is true. */
export const globalTakesOver = (): boolean => globalActive(globalMode.status);

let lastTable = "";
let settingsNow: (() => Settings) | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

function take(r: GlobalReply): boolean {
  if (r.ok) { onGlobalStatus(r.status); return true; }
  if (r.reason === "none") { onGlobalStatus(null); globalMode.old = false; globalMode.error = null; }
  else if (r.reason === "old") { onGlobalStatus(null); globalMode.old = true; globalMode.error = null; }
  else globalMode.error = r.message;
  return false;
}

/** A pushed status (null: the helper went away). A helper that just appeared gets the table. */
export function onGlobalStatus(s: GlobalStatus | null): void {
  const was = globalMode.status;
  globalMode.status = s;
  modeState.computerOn = !!s?.enabled; // what the helper really does wins
  if (s) { globalMode.old = false; globalMode.error = null; }
  if (s && !was) { lastTable = ""; later(0); }
  if (!s) lastTable = "";
}

export async function refreshGlobal(): Promise<void> { take(await backend.globalGet()); }

export async function setGlobal(patch: { enabled?: boolean; loudness?: boolean; eq?: boolean }): Promise<void> {
  if (patch.enabled === true) await pushTableNow(); // the table first, so enabling starts with the user's own curve
  take(await backend.globalSet(patch));
}

async function pushTableNow(): Promise<void> {
  if (!settingsNow || !globalMode.status) return;
  const table = buildGlobalTable(settingsNow());
  if (typeof table === "string") { globalMode.tableProblem = table; return; }
  globalMode.tableProblem = null;
  const key = JSON.stringify(table);
  if (key === lastTable) return;
  const r = await backend.globalTable(table);
  if (take(r)) lastTable = key;
}

function later(ms: number) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { timer = null; void pushTableNow(); }, ms);
}

/** The store calls this when the settings change: pushes the table 600 ms after the last change, only to a helper that has global mode. */
export function settingsChangedForGlobal(get: () => Settings): void {
  settingsNow = get;
  if (globalMode.status) later(600);
}

/** The store calls this once the helper may have an answer (page start, reconnect): asks for the status; a missing helper stays quiet. */
export function startGlobal(get: () => Settings): void {
  settingsNow = get;
  void refreshGlobal().then(() => { if (globalMode.status) later(0); });
}

/** Asks for the status now and every 5 s (the desktop app's server asks for itself). Returns the stop; call it from an $effect that reads `helper.connected`. */
export function pollGlobal(): () => void {
  void refreshGlobal();
  const t = setInterval(refreshGlobal, 5000);
  return () => clearInterval(t);
}
