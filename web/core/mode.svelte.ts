// Where Dreepy works (shared/mode.ts), the state only. No imports from the platform, the backend or global mode (they import this).
// `picked` and `follow` are the user's, kept in this browser. `computerOn` mirrors the helper's global switch: what the helper really does
// wins, so the page never claims another place while the whole computer is on.
import { fromMode, isMode, isPlace, modeOf, type Mode, type Place } from "../../shared/mode";

const PLACE = "dreepy.place", FOLLOW = "dreepy.follow", OLD = "dreepy.mode";
const read = (k: string): unknown => { try { return JSON.parse(localStorage.getItem(k) ?? "null"); } catch { return null; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

function stored(): { place: Place; follow: boolean } {
  const place = read(PLACE), follow = read(FOLLOW), old = read(OLD);
  const was = isMode(old) ? fromMode(old) : { place: "player" as Place, follow: true };
  return { place: isPlace(place) ? place : was.place, follow: typeof follow === "boolean" ? follow : was.follow };
}
const first = stored();
const seenBefore = (() => { try { return localStorage.getItem("dreepy.helperSeen") === "1"; } catch { return false; } })();

// `systemUp`: the system volume can be read. True from the start where the helper was seen before, so the levels do not jump while it is found.
export const modeState = $state({ picked: first.place, follow: first.follow, computerOn: false, systemUp: seenBefore });

let gone: ReturnType<typeof setTimeout> | null = null;
/** The helper's link says whether the system volume is there. A short gap (it restarts, the page has just loaded) does not count. */
export function systemVolumeSeen(up: boolean): void {
  if (up) { if (gone) clearTimeout(gone); gone = null; modeState.systemUp = true; }
  else if (modeState.systemUp && !gone) gone = setTimeout(() => { gone = null; modeState.systemUp = false; }, 6000);
}
if (seenBefore) systemVolumeSeen(false); // seen before, but not here yet: it has the same few seconds

export const currentPlace = (): Place => (modeState.computerOn ? "computer" : modeState.picked);
/** The system volume is followed now: it can be read, and the user did not switch that off. The whole computer always follows it. */
export const usesSystemVolume = (): boolean => modeState.computerOn || (modeState.systemUp && (modeState.follow || modeState.picked === "computer"));
/** What the extension is told. */
export const currentMode = (): Mode => modeOf(currentPlace(), usesSystemVolume());

export function storePlace(p: Place): void { modeState.picked = p; write(PLACE, p); }
// Another tab may change the place, and a page brought back by Back still holds the old one: the player must not show from stale state.
if (typeof addEventListener === "function") {
  const reread = () => (modeState.picked = stored().place);
  addEventListener("storage", (e) => { if ((e as StorageEvent).key === PLACE) reread(); });
  addEventListener("pageshow", (e) => { if ((e as PageTransitionEvent).persisted) reread(); });
}
export function storeFollow(on: boolean): void { modeState.follow = on; write(FOLLOW, on); }
