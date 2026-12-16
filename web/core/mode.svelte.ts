// The web version's mode (shared/mode.ts), the state only. No imports from the platform, the backend or global mode (they import this).
// `picked` is the user's choice, kept in this browser. `computerOn` mirrors the helper's global switch: what the helper really does wins,
// so the page never claims another mode while all system sound is on.
import { isMode, usesSystem, type Mode } from "../../shared/mode";

const KEY = "dreepy.mode";
function stored(): Mode {
  try {
    const m = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (isMode(m)) return m;
    return localStorage.getItem("dreepy.helperSeen") === "1" ? "tabs" : "music"; // not stored until the user picks
  } catch { return "music"; }
}

export const modeState = $state({ picked: stored(), computerOn: false });

export const currentMode = (): Mode => (modeState.computerOn ? "computer" : modeState.picked);
/** The current mode follows the system volume (tabs, computer). */
export const usesSystemVolume = (): boolean => usesSystem(currentMode());

export function storePicked(m: Mode): void {
  modeState.picked = m;
  try { localStorage.setItem(KEY, JSON.stringify(m)); } catch {}
}
