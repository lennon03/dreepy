import { BUILTIN_ID } from "../../shared/defaults";
import { applyMagic, findMagicValues, MAGIC_DEFAULT_DB, type MagicResult } from "../../shared/magic";
import { flatAt, fullAtDbOf } from "../../shared/math";
import { forkBuiltin } from "../../shared/profiles";
import type { VolumeGroup } from "../../shared/types";
import { app } from "../core";
import { chartRange, largestGain } from "./util";

/** The last Magic value finder run, kept while the app is open, so it can be seen and undone. */
export interface MagicRun {
  result: MagicResult;
  was: Record<string, string>; // each group's values before, in words
  before: VolumeGroup[]; // the groups before
  amount: number | undefined; // the boost amount before
  after: string; // the groups and fixed filters right after, to know whether anything changed since
  profileId: string; // the profile it was put in
  forkId: string | null; // the built-in profile was active: the new profile it made
}
export const magic = $state<{ last: MagicRun | null }>({ last: null });

const r1 = (x: number) => +x.toFixed(1), r2 = (x: number) => +x.toFixed(2);
/** A group's boost in words: max gain, curve values and Full at. */
export function groupWords(g: Pick<VolumeGroup, "curve" | "power" | "params" | "fullAtDb" | "fullAtLevelDb" | "fullAtMarker" | "filters" | "enabled">): string {
  const s = app.settings, gain = largestGain(g as VolumeGroup), full = fullAtDbOf(g, s);
  const start = g.params?.outOffset ? `, Start ${r2(g.params.outOffset)}` : "";
  const curve = g.curve === "power" ? `Power ${r2(g.power)}${start}` : g.curve;
  return `${gain > 0 ? "+" : ""}${r1(gain)} dB, ${curve}, full at ${r1(flatAt(s) - full)} dB (${r1(full)} below flat)`;
}

const state = () => JSON.stringify([app.settings.groups, app.settings.fixedFilters]);
export const refDb = () => app.settings.magicRefDb ?? MAGIC_DEFAULT_DB;

/** Fits the groups of the active profile and puts the values in. The built-in profile moves to a new one first. */
export function runMagic(): string | null {
  const s = app.settings, [lowDb, flatDb] = chartRange();
  const result = findMagicValues($state.snapshot(s.groups) as VolumeGroup[], { refDb: refDb(), flatDb, lowDb });
  if (!result) return "No group to fit: turn on a group with a filter.";
  const before = $state.snapshot(s.groups) as VolumeGroup[];
  const was = Object.fromEntries(result.groups.map((m) => [m.id, groupWords(before.find((g) => g.id === m.id)!)]));
  const fromBuiltin = s.profileId === BUILTIN_ID;
  applyMagic(s.groups, result);
  const amount = s.boostAmount;
  s.boostAmount = 1; // the values are exact, not a share of them
  let forkId: string | null = null;
  if (fromBuiltin) {
    const id = "p" + Date.now().toString(36);
    if (forkBuiltin(s, id)) { app.forked = id; forkId = id; }
  }
  magic.last = { result, was, before, amount, after: state(), profileId: s.profileId, forkId };
  return null;
}

/** True while the profile is as the finder left it. */
export const canUndo = (): boolean => !!magic.last && app.settings.profileId === magic.last.profileId && state() === magic.last.after;

/** Puts the groups back. A profile it made from the built-in one is removed again, and the built-in one is active. */
export function undoMagic() {
  const run = magic.last, s = app.settings;
  if (!run || !canUndo()) return;
  s.groups = $state.snapshot(run.before) as VolumeGroup[];
  s.boostAmount = run.amount;
  if (run.forkId) {
    const i = s.profiles.findIndex((p) => p.id === run.forkId);
    if (i >= 0) s.profiles.splice(i, 1);
    s.profileId = BUILTIN_ID;
    app.forked = null;
  }
  magic.last = null;
}
