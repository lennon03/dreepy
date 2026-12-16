// Settings: stored overrides of LIVE_DEFAULTS in chrome.storage.local (popup and service worker only; the offscreen document has no storage).
import { LIVE_DEFAULTS, type LoudnessConfig } from "../shared/loudness";
import type { Settings } from "./messages";

const KEY = "settings";

export const withDefaults = (s: Settings): LoudnessConfig => ({ ...LIVE_DEFAULTS, ...s });

export async function loadSettings(): Promise<Settings> {
  try {
    return ((await chrome.storage.local.get(KEY))[KEY] as Settings | undefined) ?? {};
  } catch {
    return {};
  }
}

export async function saveSettings(s: Settings) {
  try { await chrome.storage.local.set({ [KEY]: s }); } catch { /* not persisted */ }
}
