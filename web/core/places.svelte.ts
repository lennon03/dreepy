// The places Dreepy can work in (shared/mode.ts): what each needs, whether that is there, and the switch between them.
// The state is in mode.svelte.ts; the gear follows it in store.svelte.ts (syncGear).
import { PLAYER_MIN_DB } from "../../shared/defaults";
import { PLACES, hasPlayer, placeInfo, type Need, type Place } from "../../shared/mode";
import type { IconName } from "../player/ui/icons";
import { nav } from "../player/nav.svelte";
import { ext } from "./ext.svelte";
import { globalMode, setGlobal } from "./global.svelte";
import { helper, helperSeen, useHelper } from "./helper.svelte";
import { currentPlace, modeState, storeFollow, storePlace } from "./mode.svelte";
import { mobile } from "./mobile";
import { app, syncGear } from "./store.svelte";

/** The places this device can use. */
export const places = mobile ? PLACES.filter((p) => p.id === "player") : PLACES;

export const PLACE_ICON: Record<Place, IconName> = { player: "music", browser: "world", computer: "device-desktop" };

/** looking: not known yet. old: there, but it needs an update. */
export type NeedState = "ready" | "missing" | "old" | "looking";
export function needState(n: Need): NeedState {
  if (n === "extension") return ext.status ? (ext.status.webVolumeDb === undefined ? "old" : "ready") : ext.asked ? "missing" : "looking";
  if (n === "helper") return !helper.connected ? "missing" : globalMode.old ? "old" : "ready";
  if (!helper.connected || !globalMode.status) return "looking"; // only the helper can say
  return globalMode.status.supported ? "ready" : "missing";
}

/** The first thing the place lacks, or null when it can be used. */
export const lacks = (p: Place): Need | null => placeInfo(p).needs.find((n) => needState(n) !== "ready") ?? null;

// The first seconds after the page start the extension and the helper are still being found: no warning for them yet.
const grace = $state({ on: true });
setTimeout(() => (grace.on = false), 3000);
/** The current place lacks something now (its helper or extension went away). */
export const needsSetup = (): boolean => !grace.on && lacks(currentPlace()) !== null;

/** Opens the Sound page, with the choice of the place at its top. */
export function openPlaces(): void { nav.main.page = "sound"; nav.openTab("main"); }

/** A place picked that lacks something: the present one stays in use and the page shows what is needed (eq/PlaceNeeds.svelte). */
export const wanted = $state({ place: null as Place | null });
/** The one way a place menu picks: moves there only when nothing is lacking. */
export async function pickPlace(p: Place): Promise<void> {
  if (p !== currentPlace() && lacks(p) !== null) { wanted.place = p; return; }
  wanted.place = null;
  if (p !== currentPlace()) await setPlace(p);
}

/** After the volume that is followed changed: the gear follows, and nothing gets louder because the volume cap lets go. */
function settle(change: () => void) {
  const c0 = app.live.capCutDb, pv = app.settings.playerVolumeDb;
  change();
  syncGear(); // before the table for the helper is built, so it comes from the exact gear
  app.settings.playerVolumeDb = Math.max(PLAYER_MIN_DB, pv + Math.min(0, c0 - app.live.capCutDb)); // as foldCap (eq/util.ts), for a cap that moved
}

export const setFollow = (on: boolean): void => settle(() => storeFollow(on));

/** Moves Dreepy to a place. Leaving the whole computer turns it off at the helper first (if that fails the place stays, and the error shows). */
export async function setPlace(p: Place): Promise<void> {
  if (currentPlace() === "computer" && p !== "computer") {
    await setGlobal({ enabled: false });
    if (modeState.computerOn) { app.error = globalMode.error ?? "Whole computer could not be turned off."; return; }
  }
  settle(() => storePlace(p));
  if (p === "computer") {
    if (!helper.connected) useHelper();
    else if (globalMode.status?.supported) await setGlobal({ enabled: true });
    if (globalMode.error) app.error = globalMode.error;
  }
}

/** "Music player": switches to the player's place and opens it. `at`: the settings page to open there (nav.svelte.ts reads it). */
export async function openPlayer(at: "" | "ear" | "spatial" | "advanced" | "lab" | "visualiser" | "library" = ""): Promise<void> {
  if (!hasPlayer(currentPlace())) {
    // a page that has just started may not have the helper yet, and it has to be told to stop
    if (currentPlace() === "computer" && helperSeen()) for (let i = 0; i < 15 && !helper.connected; i++) await new Promise((r) => setTimeout(r, 100));
    await setPlace("player");
  }
  // it could not be switched: the Sound page shows the place and tries again
  if (!hasPlayer(currentPlace())) { if (!location.pathname.startsWith("/settings")) location.assign("/settings"); return; }
  location.assign(at ? `/player#${at}` : "/player");
}
