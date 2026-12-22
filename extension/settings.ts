// The copy of the user's settings (pushed by the PWA) and the live-correction switch, in chrome.storage.local
// (service worker and popup only; the offscreen document has no storage).
import { DEFAULT_SETTINGS, PLAYER_MIN_DB } from "../shared/defaults";
import { isMode, type Mode } from "../shared/mode";
import type { Settings } from "../shared/types";

const SETTINGS = "settings", LIVE = "liveCorrection", MODE = "mode", WEB_VOLUME = "webVolumeDb";

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** Settings from the PWA, minimally checked: the right shape laid over the defaults, or null for garbage. The tab keeps its own volume and the loudness lab stays off. */
export function cleanSettings(x: unknown): Settings | null {
  if (!isObj(x) || x.version !== 1 || !isObj(x.gear)) return null;
  for (const k of ["profiles", "groups", "fixedFilters", "markers"]) if (!Array.isArray(x[k])) return null;
  const d = structuredClone(DEFAULT_SETTINGS);
  const s = { ...d, ...(x as unknown as Settings), gear: { ...d.gear, ...(x.gear as object) } };
  if ((x.gear as { estimated?: unknown }).estimated === undefined) s.gear.estimated = false; // from a page older than the estimated default
  if (typeof x.fixedEnabled !== "boolean") s.fixedEnabled = true; // as shared/settings.ts: settings without the switch were heard with it on
  if (!Number.isFinite(s.preampDb)) s.preampDb = d.preampDb;
  if (!Number.isFinite(s.volumeWarnPercent)) s.volumeWarnPercent = d.volumeWarnPercent;
  s.playerVolumeDb = 0;
  delete s.loudnessLab;
  return s;
}

/** The saved copy, or null when the PWA never pushed one. */
export async function loadSettings(): Promise<Settings | null> {
  try { return cleanSettings((await chrome.storage.local.get(SETTINGS))[SETTINGS]); } catch { return null; }
}
export async function saveSettings(s: Settings) {
  try { await chrome.storage.local.set({ [SETTINGS]: s }); } catch { /* not persisted */ }
}

/** The tabs' own volume in Web volume mode: dB from the player's bottom (mute) to 0 (100%), 0 when unknown. */
export const cleanWebVolume = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) ? Math.min(0, Math.max(PLAYER_MIN_DB, x)) : 0);
/** The mode the PWA last pushed (shared/mode.ts), or null when it never did. */
export async function loadMode(): Promise<Mode | null> {
  try { const m = (await chrome.storage.local.get(MODE))[MODE]; return isMode(m) ? m : null; } catch { return null; }
}
export async function saveMode(m: Mode) {
  try { await chrome.storage.local.set({ [MODE]: m }); } catch { /* not persisted */ }
}
export async function loadWebVolume(): Promise<number> {
  try { return cleanWebVolume((await chrome.storage.local.get(WEB_VOLUME))[WEB_VOLUME]); } catch { return 0; }
}
export async function saveWebVolume(db: number) {
  try { await chrome.storage.local.set({ [WEB_VOLUME]: cleanWebVolume(db) }); } catch { /* not persisted */ }
}
/** The storage keys, for a popup that listens to changes. */
export const KEYS = { mode: MODE, webVolume: WEB_VOLUME } as const;

export async function loadLive(): Promise<boolean> {
  try { return (await chrome.storage.local.get(LIVE))[LIVE] === true; } catch { return false; }
}
export async function saveLive(on: boolean) {
  try { await chrome.storage.local.set({ [LIVE]: on }); } catch { /* not persisted */ }
}
