// G1: every remove that did not ask before (volume group, volume marker, group filter, EQ band, Set by ear
// "Start over") goes through here. Option A (A/B picker): it is done at once and a toast offers Undo for 6 s,
// which puts the item back where it was. Option B: the app's confirm dialog asks first.
// Removes that already asked (profiles, results, library folders, Reset bands, default markers) keep asking.
import { app } from "../core";
import { variant } from "../dev/variants.svelte";
import { nav } from "../player/nav.svelte";
import { undoToast } from "../player/ui/toast.svelte";
import { MAX_FILTERS, type SetId } from "./util";

export interface Removal {
  /** For the toast: "Band 3 removed." */
  done: string;
  /** For the dialog (option B). */
  title: string;
  message: string;
  label?: string;
  /** Removes it and returns how to put it back, or null when there was nothing to remove. */
  run: () => { undo: () => void; valid: () => boolean } | null;
}

export function remove(r: Removal) {
  if (variant("G1") === "B") { nav.confirm = { title: r.title, message: r.message, label: r.label ?? "Remove", run: () => void r.run() }; return; }
  const u = r.run();
  if (u) undoToast.show({ text: r.done, ...u });
}

/**
 * Takes item i out of the list `home()` gives. Undo puts it back at i while `home()` is still that list
 * (not after a profile switch, or after the EQ tab's own undo replaced the lists) and it has room.
 */
export function spliceOut<T>(home: () => T[] | undefined, i: number, max = Infinity) {
  const list = home();
  if (!list || i < 0 || i >= list.length) return null;
  const [item] = list.splice(i, 1);
  return {
    undo: () => list.splice(Math.min(i, list.length), 0, item!),
    valid: () => home() === list && list.length < max,
  };
}

/** A filter: an EQ band (set "fixed") or a volume group's filter. */
export function removeFilter(set: SetId, i: number) {
  const g = set === "fixed" ? null : app.settings.groups.find((x) => x.id === set);
  if (set !== "fixed" && !g) return;
  const name = g ? `${g.name} filter ${i + 1}` : `Band ${i + 1}`;
  remove({
    done: `${name} removed.`,
    title: g ? "Remove filter" : "Remove band",
    message: g ? `Remove filter ${i + 1} from the group "${g.name}"?` : `Remove band ${i + 1} from this profile?`,
    run: () => spliceOut(() => (set === "fixed" ? app.settings.fixedFilters : app.settings.groups.find((x) => x.id === set)?.filters), i, MAX_FILTERS),
  });
}
