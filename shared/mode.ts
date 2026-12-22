// Where Dreepy works, and which volume it follows.
//
// The user makes one choice, the place: the player, the browser, or the whole computer. The system volume is not a choice they have to
// get right: it is followed whenever it can be read (the helper runs), unless they switched that off.
//
// `Mode` is what the extension and the saved settings of older versions speak. It follows from the place (modeOf); nobody picks it.
import { setEstimated } from "./gear";
import type { Settings } from "./types";

export type Place = "player" | "browser" | "computer";
export type Need = "extension" | "helper" | "apo";

export const PLACES: readonly { id: Place; title: string; line: string; needs: readonly Need[] }[] = [
  { id: "player", title: "Dreepy player", line: "Your music files", needs: [] },
  { id: "browser", title: "Browser", line: "Every tab", needs: ["extension"] },
  { id: "computer", title: "Whole computer", line: "Every app", needs: ["helper", "apo"] },
];
export const placeInfo = (p: Place) => PLACES.find((x) => x.id === p)!;
export const isPlace = (x: unknown): x is Place => x === "player" || x === "browser" || x === "computer";
/** The music player (library, queue, lyrics, visualiser, play bar) is there only in the player's own place. Elsewhere only the settings show. */
export const hasPlayer = (p: Place): boolean => p === "player";
/** The settings pages left out. `alone`: the settings as a page without the player. Set by ear stays, to say what it needs. */
export const hiddenEntries = (alone: boolean): readonly string[] => (!alone ? [] : ["library"]);

/** music: tabs are left alone. tabs: tabs follow the system volume. web: tabs have a volume of their own. computer: everything, through the helper. */
export type Mode = "music" | "tabs" | "web" | "computer";
export const isMode = (x: unknown): x is Mode => x === "music" || x === "tabs" || x === "web" || x === "computer";

/** The mode of a place; `system`: the system volume is read and followed now. */
export const modeOf = (p: Place, system: boolean): Mode => (p === "player" ? "music" : p === "computer" ? "computer" : system ? "tabs" : "web");

/** What a mode saved by an older version means now. Only "web" was a wish to ignore the system volume. */
export const fromMode = (m: Mode): { place: Place; follow: boolean } =>
  ({ place: m === "music" ? "player" : m === "computer" ? "computer" : "browser", follow: m !== "web" });

/**
 * Exact gear specs only count while the system volume is read (`system`). While it is not, the gear is "estimated" and marked
 * `exactLater`, so it gets its exact specs back. Changes `s`; true when it did. Gear the user made "Don't know" has no mark and stays so.
 */
export function syncGear(system: boolean, s: Settings): boolean {
  if (!system) {
    if (s.gear.estimated) return false;
    setEstimated(s, true);
    s.gear.exactLater = true;
    return true;
  }
  if (!s.gear.estimated || !s.gear.exactLater) return false;
  setEstimated(s, false);
  delete s.gear.exactLater;
  return true;
}
