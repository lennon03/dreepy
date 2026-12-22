import { applyMagic, findMagicValues, MAGIC_DEFAULT_DB, type MagicResult } from "../../shared/magic";
import { flatAt, fullAtDbOf } from "../../shared/math";
import type { VolumeGroup } from "../../shared/types";
import { app } from "../core";
import { canUndoChange, changeGroups, undoChange, type GroupChange } from "./groupChange.svelte";
import { chartRange, fmtLevel, largestGain } from "./util";

/** The last Magic value finder run, kept while the app is open, so it can be seen and undone. */
export interface MagicRun extends GroupChange {
  result: MagicResult;
  was: Record<string, string>; // each group's values before, in words
}
export const magic = $state<{ last: MagicRun | null }>({ last: null });

const r1 = (x: number) => +x.toFixed(1), r2 = (x: number) => +x.toFixed(2);
/** A group's boost in words: max gain, curve values and below which volume it is full. */
export function groupWords(g: Pick<VolumeGroup, "curve" | "power" | "params" | "fullAtDb" | "fullAtLevelDb" | "fullAtMarker" | "filters" | "enabled">): string {
  const s = app.settings, gain = largestGain(g as VolumeGroup), full = fullAtDbOf(g, s);
  const start = g.params?.outOffset ? `, Start ${r2(g.params.outOffset)}` : "";
  const curve = g.curve === "power" ? `Power ${r2(g.power)}${start}` : g.curve;
  return `${gain > 0 ? "+" : ""}${r1(gain)} dB, ${curve}, full below ${fmtLevel(flatAt(s) - full)}`;
}

export const refDb = () => app.settings.magicRefDb ?? MAGIC_DEFAULT_DB;

/** Fits the groups of the active profile and puts the values in. The built-in profile moves to a new one first. */
export function runMagic(): string | null {
  const s = app.settings, [lowDb, flatDb] = chartRange();
  const result = findMagicValues($state.snapshot(s.groups) as VolumeGroup[], { refDb: refDb(), flatDb, lowDb });
  if (!result) return "No group to fit: turn on a group with a filter.";
  const was = Object.fromEntries(result.groups.map((m) => [m.id, groupWords(s.groups.find((g) => g.id === m.id)!)]));
  magic.last = { ...changeGroups((groups) => applyMagic(groups, result)), result, was };
  return null;
}

/** True while the profile is as the finder left it. */
export const canUndo = (): boolean => canUndoChange(magic.last);
/** Puts the groups back. */
export function undoMagic() { if (undoChange(magic.last)) magic.last = null; }
