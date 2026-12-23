import { applyMagic, findMagicValues, MAGIC_DEFAULT_DB, type MagicResult } from "../../shared/magic";
import { boostAmountOf, flatAt, fullAtDbOf } from "../../shared/math";
import type { VolumeGroup } from "../../shared/types";
import { app } from "../core";
import { canUndoChange, changeGroups, undoChange, type GroupChange } from "./groupChange.svelte";
import { loud } from "./loud.svelte";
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

const boosts = () => new Map(loud.r.groups.map((g) => [g.id, g.boostDb]));
let ramp: { timer: ReturnType<typeof setInterval>; to: number; profileId: string } | null = null;
/** Ends a running ease: the amount is where it was heading, also in a profile that was left meanwhile. */
function settle() {
  if (!ramp) return;
  clearInterval(ramp.timer);
  const s = app.settings, p = s.profiles.find((x) => x.id === ramp!.profileId);
  if (s.profileId === ramp.profileId) s.boostAmount = ramp.to;
  else if (p) p.boostAmount = ramp.to;
  ramp = null;
}
/**
 * Runs a change that may raise the boost at this volume. What it adds then comes in over 3 seconds, never at once. Moving the
 * Boost slider meanwhile ends it.
 */
export function easeIn(change: () => void) {
  const before = boosts();
  settle(); // in the same task as the change: nothing is heard of it
  change();
  const s = app.settings, to = boostAmountOf(s);
  let share = 1;
  for (const [id, db] of boosts()) {
    const was = Math.max(0, before.get(id) ?? 0);
    if (db > was + 1) share = Math.min(share, was / db);
  }
  if (share === 1) return;
  const from = to * share, profileId = s.profileId;
  let step = 0, put = (s.boostAmount = from);
  ramp = {
    to, profileId,
    timer: setInterval(() => {
      if (app.settings.profileId !== profileId || app.settings.boostAmount !== put) {
        if (app.settings.profileId === profileId) { clearInterval(ramp!.timer); ramp = null; } else settle();
        return;
      }
      app.settings.boostAmount = put = from + ((to - from) * ++step) / 30;
      if (step >= 30) settle();
    }, 100),
  };
}

export const refDb = () => app.settings.magicRefDb ?? MAGIC_DEFAULT_DB;

/** Fits the groups of the active profile and puts the values in. The built-in profile moves to a new one first. */
export function runMagic(): string | null {
  const s = app.settings, [lowDb, flatDb] = chartRange();
  const result = findMagicValues($state.snapshot(s.groups) as VolumeGroup[], { refDb: refDb(), flatDb, lowDb });
  if (!result) return "No group to fit: turn on a group with a filter.";
  const was = Object.fromEntries(result.groups.map((m) => [m.id, groupWords(s.groups.find((g) => g.id === m.id)!)]));
  easeIn(() => { magic.last = { ...changeGroups((groups) => applyMagic(groups, result)), result, was }; });
  return null;
}

/** True while the profile is as the finder left it. */
export const canUndo = (): boolean => canUndoChange(magic.last);
/** Puts the groups back. */
export function undoMagic() { easeIn(() => { if (undoChange(magic.last)) magic.last = null; }); }
