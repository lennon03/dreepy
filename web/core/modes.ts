// The web version's mode (shared/mode.ts): what each mode needs and whether that is there, and the switch itself.
// The state is in mode.svelte.ts; the gear follows the mode in store.svelte.ts (syncGear).
import { PLAYER_MIN_DB } from "../../shared/defaults";
import { MODES, type Mode } from "../../shared/mode";
import type { IconName } from "../player/ui/icons";
import { nav } from "../player/nav.svelte";
import { ext } from "./ext.svelte";
import { globalMode, setGlobal } from "./global.svelte";
import { helper, useHelper } from "./helper.svelte";
import { currentMode, modeState, storePicked } from "./mode.svelte";
import { app, syncGear } from "./store.svelte";

export const MODE_ICON: Record<Mode, IconName> = { music: "music", tabs: "layout-grid", web: "volume", computer: "headphones" };

/** What a mode lacks: `missing` names the setup row to open, `note` says it in a line. */
export interface Avail { ok: boolean; note: string; missing: "extension" | "helper" | "apo" | null }
const OK: Avail = { ok: true, note: "", missing: null };

export function availability(m: Mode): Avail {
  const noExt = ext.asked && !ext.status, noHelper = !helper.connected;
  const oldExt = !!ext.status && ext.status.webVolumeDb === undefined; // an extension from before the web volume
  if (m === "web") return noExt ? { ok: false, note: "Needs the browser extension", missing: "extension" } : oldExt ? { ok: false, note: "Update the browser extension", missing: "extension" } : OK;
  if (m === "tabs") {
    if (noExt && noHelper) return { ok: false, note: "Needs the extension and the volume helper", missing: "extension" };
    if (noExt) return { ok: false, note: "Needs the browser extension", missing: "extension" };
    if (noHelper) return { ok: false, note: "Needs the volume helper", missing: "helper" };
    return OK;
  }
  if (m === "computer") {
    if (noHelper) return { ok: false, note: "Needs the helper", missing: "helper" };
    if (globalMode.old) return { ok: false, note: "The helper needs an update", missing: "helper" };
    const st = globalMode.status;
    if (st && !st.supported) return { ok: false, note: st.problem ?? "The sound software (Equalizer APO) was not found", missing: "apo" };
  }
  return OK;
}

// The first seconds after the page start the extension and the helper are still being found: no warning for them yet.
const grace = $state({ on: true });
setTimeout(() => (grace.on = false), 3000);
/** The current mode lacks something now (its helper or extension went away): the menu button shows a warning dot. */
export const needsSetup = (): boolean => !grace.on && !availability(currentMode()).ok;

/** Settings, Mode, scrolled to the row that needs something. */
export function openSetup(what: "extension" | "helper" | "apo" | null = null): void {
  nav.toSetup = what;
  nav.main.page = "mode";
  nav.openTab("main");
}

/** The menu's choice: a mode that cannot be used now does not change the mode, it opens its setup. */
export async function pickMode(m: Mode): Promise<void> {
  const a = availability(m);
  if (!a.ok) return openSetup(a.missing);
  await setMode(m);
}

/** Switches the mode. Leaving Whole computer turns it off at the helper first (if that fails the mode stays, and the error shows). */
export async function setMode(m: Mode): Promise<void> {
  const s = app.settings, c0 = app.live.capCutDb, pv = s.playerVolumeDb; // the cut now, so nothing gets louder when the cap lets go
  if (currentMode() === "computer" && m !== "computer") {
    await setGlobal({ enabled: false });
    if (modeState.computerOn) { app.error = globalMode.error ?? "All system sound could not be turned off."; return; }
  }
  storePicked(m);
  syncGear(); // before the table for the helper is built, so it comes from the exact gear
  const c1 = app.live.capCutDb;
  app.settings.playerVolumeDb = Math.max(PLAYER_MIN_DB, pv + Math.min(0, c0 - c1)); // as foldCap (eq/util.ts), for a cap that moved
  if (m === "computer") {
    if (!helper.connected) useHelper();
    else if (globalMode.status?.supported) await setGlobal({ enabled: true });
    if (globalMode.error) app.error = globalMode.error;
  }
}

/** Picked Whole computer but the helper has it off (it appeared later, or it was turned off there): the page offers "Turn on". */
export const computerWaiting = (): boolean => currentMode() === "computer" && !modeState.computerOn;

export const modeInfo = (m: Mode) => MODES.find((x) => x.id === m)!;
