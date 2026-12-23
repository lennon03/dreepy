// The settings pages by name. The Sound page is where the settings open and the way to all the others (no side menu); each name is
// also an address, /settings/<name>. `up`: the page its way back leads to.
import { nav, type EqTab, type MainPage } from "../player/nav.svelte";
import { eqName } from "./globalText";

export interface Entry { id: string; label: string; up?: string; on: () => boolean; open: () => void }
const main = (id: MainPage, label: string, up?: string): Entry => ({ id, label, up, on: () => nav.settings === "main" && nav.main.page === id, open: () => { nav.main.page = id; nav.openTab("main"); } });
const eq = (tab: EqTab, label: string, up?: string): Entry => ({ id: tab, label, up, on: () => nav.settings === "equalizer" && nav.eq.tab === tab, open: () => { nav.eq.tab = tab; nav.openTab("equalizer"); } });

export const entries: Entry[] = [
  main("sound", "Sound"),
  main("gear", "Loudness"),
  eq("ear", "Set by ear"),
  main("magic", "Magic finder"),
  eq("peq", "Equalizer"),
  main("spatial", "Spatial audio"),
  { id: "library", label: "Library", on: () => nav.settings === "library", open: () => nav.openTab("library") },
  main("visualiser", "Visualiser"),
  main("export", "Export and reset"),
  main("lab", "Loudness lab"),
  main("advanced", "Advanced"),
  eq("preview", "Volume boost", "advanced"),
  main("output", eqName(), "advanced"),
  main("about", "About", "advanced"),
];
/** Opens a page by its name (an address, a row of the Sound page). */
export const openEntry = (id: string) => entries.find((e) => e.id === id)?.open();
/** The page that shows. */
export const current = (): Entry | undefined => entries.find((e) => e.on());
