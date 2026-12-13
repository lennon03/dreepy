// G1: every remove that did not ask before (volume group, volume marker, group filter, EQ band, Set by ear
// "Start over") goes through here: the app's confirm dialog asks first.
// Removes that already asked (profiles, results, library folders, Reset bands, default markers) keep asking.
import { app } from "../core";
import { nav } from "../player/nav.svelte";
import { change, type SetId } from "./util";

export interface Removal {
  title: string;
  message: string;
  label?: string;
  /** Removes it, once the dialog is confirmed. */
  run: () => void;
}

export function remove(r: Removal) {
  nav.confirm = { title: r.title, message: r.message, label: r.label ?? "Remove", run: r.run };
}

/** A filter: an EQ band (set "fixed") or a volume group's filter. */
export function removeFilter(set: SetId, i: number) {
  const g = set === "fixed" ? null : app.settings.groups.find((x) => x.id === set);
  if (set !== "fixed" && !g) return;
  remove({
    title: g ? "Remove filter" : "Remove band",
    message: g ? `Remove filter ${i + 1} from the group "${g.name}"?` : `Remove band ${i + 1} from this profile?`,
    run: () => change(set, (l) => { if (i < l.length) l.splice(i, 1); }),
  });
}
