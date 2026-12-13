import { persist } from "../core/persist.svelte";
// The Set by ear draft, kept in memory while the tab is left: the song, the loop, the markers used as steps and the gains made at each.
import type { EarResult } from "../../shared/types";
import { app, player } from "../core";
import { atLevel, largestGain, marksOf } from "./util";

export interface Step { id: string; name: string; db: number; color: string }
export interface Plotted { levelDb: number; marker?: string; name: string; boosts: Record<string, number> }
export interface Draft {
  songId: number | null; song: string;
  loop: { startSec: number; endSec: number } | null;
  pick: string[]; // markers turned on as steps
  touched?: boolean; // a group slider was moved (or a result was loaded): the sliders stop following the volume
  steps: Step[]; // quietest first, once confirmed
  now: Record<string, number>; // the boosts of the sliders (by group id): what you hear, at any level
  confirmed: boolean;
  cur: string; // "markers", "map" or "result"
  editing: string | null; // id of the result this draft saves into
  plotted: Plotted[]; // the dots on the volume change graph, added by "Plot values"; they are what is saved
  resume: boolean; // opened from the history: the tab starts it by itself
}
export const ear = $state<{ draft: Draft | null; activeId: string | null }>({ draft: null, activeId: null });
// the result being worked on is remembered across reloads
persist("dreepy.earActive", () => ear.activeId, (v) => { if (typeof v === "string") ear.activeId = v; });
// an unfinished Set by ear (markers, plotted dots, loop) survives a reload; it comes back as "Continue"
persist("dreepy.earDraft", () => ear.draft, (v) => { if (v && typeof v === "object") ear.draft = { ...v, resume: false }; });

export const songLabel = () => (player.current ? `${player.current.artist} - ${player.current.title}` : "");
/** The groups that can be tuned: the ones with an enabled filter that does something. */
export const earGroups = () => app.settings.groups.filter((g) => largestGain(g) !== 0);
/** The default steps: Low and High, else the quietest and the second loudest marker. */
export function defaultPick(): string[] {
  const l = marksOf(app.settings.markers);
  const ids = l.some((m) => m.id === "low") && l.some((m) => m.id === "high") ? ["low", "high"] : [l[0]?.id, l.at(-2)?.id];
  return ids.filter((x): x is string => !!x);
}
export function newDraft(): Draft {
  return { songId: player.current?.id ?? null, song: songLabel(), loop: null, pick: defaultPick(), steps: [], now: {}, confirmed: false, cur: "markers", editing: null, plotted: [], resume: false };
}
/** The preset curve's boosts at a level, for every group that can be tuned (pure: nothing is played or changed). */
export function seedBoosts(db: number): Record<string, number> {
  const r = atLevel(db, { settings: { ...app.settings, eqEnabled: true, volumeEqEnabled: true } });
  return Object.fromEntries(earGroups().map((g) => { const v = r.groups.find((x) => x.id === g.id)?.boostDb; return [g.id, Number.isFinite(v) ? v! : 0]; }));
}
/** Loads a saved result into the draft, at its first marker. Groups it lacks are seeded from the preset; groups that are gone are ignored. The volume does not move. */
export function loadResult(r: EarResult) {
  const marks = marksOf(app.settings.markers);
  const d = newDraft();
  d.steps = r.points.map((p, i) => ({ id: p.marker ?? "p" + i, name: p.name, db: p.levelDb, color: marks.find((m) => m.id === p.marker)?.color ?? "var(--text2)" }));
  d.pick = d.steps.map((s) => s.id);
  d.plotted = r.points.map((p) => {
    const seed = seedBoosts(p.levelDb);
    return { levelDb: p.levelDb, ...(p.marker ? { marker: p.marker } : {}), name: p.name, boosts: Object.fromEntries(Object.entries(seed).map(([id, v]) => [id, p.boosts[id] ?? v])) };
  });
  d.now = { ...d.plotted[0]?.boosts };
  d.touched = true; // a loaded result keeps its own values
  d.confirmed = true; d.cur = "map"; d.editing = r.id; d.resume = true;
  ear.draft = d; ear.activeId = r.id;
}
