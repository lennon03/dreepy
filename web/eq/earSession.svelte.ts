import { persist } from "../core/persist.svelte";
// The Set by ear draft, kept in memory while the tab is left: the song, the loop and the dots made so far. Also the last result that was put in use, for its Undo.
import type { EarResult } from "../../shared/types";
import { app, player } from "../core";
import { canUndoChange, changeGroups, undoChange, type GroupChange } from "./groupChange.svelte";
import { preview } from "./previewState.svelte";
import { applyEar, largestGain } from "./util";

export interface Plotted { levelDb: number; marker?: string; name: string; boosts: Record<string, number> }
export interface Draft {
  songId: number | null; song: string;
  loop: { startSec: number; endSec: number } | null;
  cur: "markers" | "map";
  editing: string | null; // id of the result this draft saves into
  plotted: Plotted[]; // the dots, quietest first; they are what is saved
  touched: { levelDb: number; boosts: Record<string, number> } | null; // the sliders moved at this level, not plotted yet; at other levels they follow the dots and the curve
  resume: boolean; // opened with Edit: the tab starts it by itself
}
/** A draft an older version kept too: it had more fields, and a third step. */
function cleanDraft(v: unknown): Draft | null {
  if (!v || typeof v !== "object") return null;
  const d = v as Partial<Draft>, t = d.touched;
  const plotted = (Array.isArray(d.plotted) ? d.plotted : []).filter((p) => p && Number.isFinite(p.levelDb) && p.boosts && typeof p.boosts === "object").sort((a, b) => a.levelDb - b.levelDb);
  return {
    songId: d.songId ?? null, song: typeof d.song === "string" ? d.song : "", loop: d.loop ?? null, cur: d.cur === "markers" ? "markers" : "map",
    editing: typeof d.editing === "string" ? d.editing : null, plotted, touched: t && Number.isFinite(t.levelDb) && t.boosts ? t : null, resume: false,
  };
}
export const ear = $state<{ draft: Draft | null; activeId: string | null; used: (GroupChange & { id: string }) | null }>({ draft: null, activeId: null, used: null });
// the result being worked on is remembered across reloads
persist("dreepy.earActive", () => ear.activeId, (v) => { if (typeof v === "string") ear.activeId = v; });
// an unfinished Set by ear (dots, loop) survives a reload; it comes back as "Continue"
persist("dreepy.earDraft", () => ear.draft, (v) => { ear.draft = cleanDraft(v); });
persist("dreepy.earUsed", () => ear.used, (v) => { if (v && typeof v === "object" && Array.isArray(v.before) && typeof v.after === "string") ear.used = v; });

export const songLabel = () => (player.current ? `${player.current.artist} - ${player.current.title}` : "");
/** The groups that can be tuned: the ones with an enabled filter that does something. */
export const earGroups = () => app.settings.groups.filter((g) => largestGain(g) !== 0);
export function newDraft(cur: Draft["cur"]): Draft {
  return { songId: player.current?.id ?? null, song: songLabel(), loop: null, cur, editing: null, plotted: [], touched: null, resume: false };
}
/** Opens a saved result to change it. The volume does not move. */
export function loadResult(r: EarResult) {
  const d = newDraft("map");
  d.plotted = r.points.map((p) => ({ levelDb: p.levelDb, ...(p.marker ? { marker: p.marker } : {}), name: p.name, boosts: { ...p.boosts } }));
  d.editing = r.id; d.resume = true;
  ear.draft = d; ear.activeId = r.id;
}

const MAX_RESULTS = 30;
/** Saves a result, the newest first, and puts it in use. */
export function keepResult(r: EarResult) {
  const list = app.settings.earResults, i = list.findIndex((x) => x.id === r.id);
  if (i >= 0) list.splice(i, 1);
  list.unshift(r);
  if (list.length > MAX_RESULTS) list.length = MAX_RESULTS;
  ear.activeId = r.id;
  useResult(r);
}
/** Puts a result in this profile's groups: from then on it is what you hear. */
export function useResult(r: EarResult) {
  player.boostOverride = null;
  ear.used = { ...changeGroups((groups) => applyEar(groups, r)), id: r.id };
  preview.earId = r.id;
}
export const canUndoResult = (id: string) => ear.used?.id === id && canUndoChange(ear.used);
/** Back to the sound from before useResult(). The result stays in the list. */
export function undoResult() { if (undoChange(ear.used)) ear.used = null; }
