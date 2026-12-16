// The copy of the user's settings (pushed by the PWA) and the live-correction switch, in chrome.storage.local
// (service worker and popup only; the offscreen document has no storage).
import { DEFAULT_SETTINGS } from "../shared/defaults";
import type { Settings } from "../shared/types";

const SETTINGS = "settings", LIVE = "liveCorrection";

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** Settings from the PWA, minimally checked: the right shape laid over the defaults, or null for garbage. The tab keeps its own volume and the loudness lab stays off. */
export function cleanSettings(x: unknown): Settings | null {
  if (!isObj(x) || x.version !== 1 || !isObj(x.gear)) return null;
  for (const k of ["profiles", "groups", "fixedFilters", "markers"]) if (!Array.isArray(x[k])) return null;
  const d = structuredClone(DEFAULT_SETTINGS);
  const s = { ...d, ...(x as unknown as Settings), gear: { ...d.gear, ...(x.gear as object) } };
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

export async function loadLive(): Promise<boolean> {
  try { return (await chrome.storage.local.get(LIVE))[LIVE] === true; } catch { return false; }
}
export async function saveLive(on: boolean) {
  try { await chrome.storage.local.set({ [LIVE]: on }); } catch { /* not persisted */ }
}
