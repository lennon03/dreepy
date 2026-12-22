// The settings pages by name. The Sound page is where the settings open and the way to all the others (no side menu); each name is
// also an address, /settings/<name>.
import { nav, type EqTab, type MainPage } from "../player/nav.svelte";

export interface Entry { id: string; label: string; on: () => boolean; open: () => void }
const main = (id: MainPage, label: string): Entry => ({ id, label, on: () => nav.settings === "main" && nav.main.page === id, open: () => { nav.main.page = id; nav.openTab("main"); } });
const eq = (tab: EqTab, label: string): Entry => ({ id: tab, label, on: () => nav.settings === "equalizer" && nav.eq.tab === tab, open: () => { nav.eq.tab = tab; nav.openTab("equalizer"); } });

export const entries: Entry[] = [
  main("sound", "Sound"),
  main("where", "Where it works"),
  main("gear", "Volume"),
  { id: "library", label: "Library", on: () => nav.settings === "library", open: () => nav.openTab("library") },
  eq("preview", "Volume boost"),
  eq("peq", "Equalizer"),
  main("spatial", "Spatial & convolution"),
  eq("ear", "Set by ear"),
  main("advanced", "Advanced"),
  main("about", "About"),
];
/** Opens a page by its name (an address, a row of the Sound page). */
export const openEntry = (id: string) => entries.find((e) => e.id === id)?.open();
/** The page that shows. */
export const current = (): Entry | undefined => entries.find((e) => e.on());
