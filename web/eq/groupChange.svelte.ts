// One change to the active profile's volume groups that can be taken back: the Magic finder and "Use this sound" of Set by ear.
import { BUILTIN_ID } from "../../shared/defaults";
import { forkBuiltin } from "../../shared/profiles";
import type { VolumeGroup } from "../../shared/types";
import { app } from "../core";

export interface GroupChange {
  before: VolumeGroup[]; // the groups before
  amount: number | undefined; // the boost amount before
  after: string; // the groups and fixed filters right after, to know whether anything changed since
  profileId: string; // the profile it was put in
  forkId: string | null; // the built-in profile was active: the new profile it made
}
const state = () => JSON.stringify([app.settings.groups, app.settings.fixedFilters]);

/** Runs `change` on the groups of the active profile. The built-in profile moves to a new one first, and the boost amount goes to 100%. */
export function changeGroups(change: (groups: VolumeGroup[]) => void): GroupChange {
  const s = app.settings, amount = s.boostAmount;
  const before = $state.snapshot(s.groups) as VolumeGroup[];
  change(s.groups);
  s.boostAmount = 1; // the values are exact, not a share of them
  let forkId: string | null = null;
  if (s.profileId === BUILTIN_ID) {
    const id = "p" + Date.now().toString(36);
    if (forkBuiltin(s, id)) { app.forked = id; forkId = id; }
  }
  return { before, amount, after: state(), profileId: s.profileId, forkId };
}

/** True while the profile is as the change left it. */
export const canUndoChange = (c: GroupChange | null): boolean => !!c && app.settings.profileId === c.profileId && state() === c.after;

/** Puts the groups back. A profile it made from the built-in one is removed again, and the built-in one is active. */
export function undoChange(c: GroupChange | null): boolean {
  const s = app.settings;
  if (!c || !canUndoChange(c)) return false;
  s.groups = $state.snapshot(c.before) as VolumeGroup[];
  s.boostAmount = c.amount;
  if (c.forkId) {
    const i = s.profiles.findIndex((p) => p.id === c.forkId);
    if (i >= 0) s.profiles.splice(i, 1);
    s.profileId = BUILTIN_ID;
    app.forked = null;
  }
  return true;
}
