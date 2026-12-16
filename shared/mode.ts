// The one mode choice of the web version (Settings, Mode): what Dreepy changes the sound of, and what it reads for the volume.
import { setEstimated } from "./gear";
import type { Settings } from "./types";

export type Mode = "music" | "tabs" | "web" | "computer";

export const MODES: readonly { id: Mode; title: string; line: string; needs: string }[] = [
  { id: "music", title: "Music", line: "Only the music you play in Dreepy. You set the volume with the player's slider.", needs: "Nothing to install." },
  { id: "tabs", title: "Music + browser tabs", line: "Dreepy and your browser tabs, following your system volume.", needs: "Extension and helper." },
  { id: "web", title: "Web volume", line: "Browser tabs like YouTube, with a volume you set in Dreepy or the extension. Your system volume is ignored: leave it where it is.", needs: "Extension." },
  { id: "computer", title: "Whole computer", line: "Everything your computer plays, through the helper.", needs: "Helper and Equalizer APO (Linux: EasyEffects)." },
];

export const isMode = (x: unknown): x is Mode => x === "music" || x === "tabs" || x === "web" || x === "computer";
/** These modes follow the system volume (read through the helper); the others ignore it. */
export const usesSystem = (m: Mode): boolean => m === "tabs" || m === "computer";
export const modeTitle = (m: Mode): string => MODES.find((x) => x.id === m)!.title;

/**
 * Exact gear specs only count where the system volume is read. In music and web the gear is "estimated", and the gear profiles
 * that were switched over are remembered (`ids`), so tabs and computer give back their exact specs. Changes `s`; returns the new
 * list, or null when nothing changed. A profile the user made "Don't know" themselves is not in the list and stays so.
 */
export function syncGear(mode: Mode, s: Settings, ids: string[]): string[] | null {
  const id = s.gearProfileId;
  if (!usesSystem(mode)) {
    if (s.gear.estimated) return null;
    setEstimated(s, true);
    return ids.includes(id) ? ids : [...ids, id];
  }
  if (!s.gear.estimated || !ids.includes(id)) return null;
  setEstimated(s, false);
  return ids.filter((x) => x !== id);
}
