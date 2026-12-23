// UI-only state: current page, history, windows, menus and popovers. Panel sizes are kept in localStorage.
import type { IconName } from "./ui/icons";
import { persist } from "../core/persist.svelte";
import { theatre } from "./theatre/state.svelte";

/** Fingers, no mouse: one tap opens or plays what takes a double click with a mouse. */
export const touch = () => matchMedia("(hover: none)").matches;

export type View =
  | { kind: "albums" } | { kind: "artists" } | { kind: "tracks" } | { kind: "liked" }
  | { kind: "album"; key: string } | { kind: "artist"; name: string } | { kind: "playlist"; id: number }
  | { kind: "spatial" };
export type SettingsTab = "library" | "equalizer" | "main";
export type EqTab = "preview" | "peq" | "ear";
/** The settings pages that are not the library or an equalizer tab, each its own entry in the settings nav. */
export const MAIN_PAGES = ["sound", "gear", "magic", "spatial", "visualiser", "export", "lab", "advanced", "output", "about"] as const;
export type MainPage = (typeof MAIN_PAGES)[number];
/** Page names an older version saved. */
const OLD_PAGES: Record<string, MainPage> = { where: "gear", mode: "gear", extension: "gear", global: "gear" };
const mainPage = (x: unknown): MainPage => MAIN_PAGES.find((p) => p === x) ?? OLD_PAGES[String(x)] ?? "sound";

export interface MenuItem { label: string; icon?: IconName; /** An 18x14 line drawing before the label, shown next to the check mark. */ curve?: string; run: () => void; confirm?: string; checked?: boolean }
export type Menu = (MenuItem | "sep")[];
export interface Popover { x: number; y: number; id: number | null; value: string; add: number[] }
export interface Confirm { title: string; message: string; label: string; run: () => void }
export interface Sort { col: string; desc: boolean }

export const SIZES = { sidebar: [225, 175, 350], queue: [275, 225, 800], left: [275, 150, 500], right: [250, 210, 500] } as const;
/** What shows at the bottom of the sidebar: the boost at this volume ("gain", as saved by older versions), or one of the visualiser's looks. */
export const SIDEBAR_VIS = [["gain", "Boost"], ["bars", "Bars"], ["wave", "Wave"], ["rings", "Rings"], ["orbit", "Orbit"], ["mirror", "Mirror"]] as const;
export type SidebarVis = (typeof SIDEBAR_VIS)[number][0];
type Panel = keyof typeof SIZES;
interface Saved {
  collapsed: boolean; queueOpen: boolean; /** Shown in the queue's place. */ lyricsOpen: boolean; /** Lyrics may be looked up on lrclib.net. */ lyricsWeb: boolean; albumGrid: boolean; /** The look of the Spatial audio view. */ room: "studio" | "living" | "ring"; /** Where each look was last seen from. */ seen: Partial<Record<"studio" | "living" | "ring", "room" | "listener" | "above">>; /** In the living room. */ roomWalls: boolean; roomSpeakers: boolean; sidebarVis: SidebarVis;
  /** Set by ear: plot dots, or compare versions; and the graph of the second. */ earWay: "plot" | "compare"; earGraph: "detailed" | "simple";
  size: Record<Panel, number>; sort: Record<string, Sort>; cols: Record<string, Record<string, number>>;
}
const KEY = "sev-ui";
function load(): Saved {
  const d: Saved = { collapsed: false, queueOpen: true, lyricsOpen: false, lyricsWeb: false, albumGrid: true, room: "studio", seen: {}, roomWalls: true, roomSpeakers: true, sidebarVis: "gain", earWay: "plot", earGraph: "detailed", size: { sidebar: 225, queue: 275, left: 275, right: 250 }, sort: {}, cols: {} };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Saved>;
    return { ...d, ...s, size: { ...d.size, ...s.size } };
  } catch { return d; }
}

class Nav {
  view = $state<View>({ kind: "albums" });
  /** Counts the times a page was asked for, also one that already shows: the phone's sheets close then. */
  went = $state(0);
  stack = $state<View[]>([]);
  ahead = $state<View[]>([]);
  settings = $state<SettingsTab | null>(null);
  /** Where the equalizer is, kept between visits. */
  eq = $state<{ tab: EqTab }>({ tab: "preview" });
  /** Which of the main pages shows. */
  main = $state<{ page: MainPage }>({ page: "sound" });
  /** The Loudness page should open at the markers (true) or the limit when it shows; that page takes the flag. */
  toRange = $state<boolean | "limit">(false);
  /** The Visualiser page should scroll to its choice; VisPicker takes the flag. */
  toVis = $state(false);
  searchOpen = $state(false);
  /** Track ids waiting for a playlist to be picked. */
  addTo = $state<number[] | null>(null);
  menu = $state<{ x: number; y: number; items: Menu } | null>(null);
  popover = $state<Popover | null>(null);
  confirm = $state<Confirm | null>(null);
  /** Stops the flow that is running on a settings page (a measurement, Set by ear). Escape calls it before it leaves the page. */
  stop = $state<(() => void) | null>(null);
  ui = $state<Saved>(load());
  /** The settings shown as a page of their own (/settings): no player, no library, no Set by ear. */
  standalone = $state(false);
  /** A phone's width: the sidebar is a drawer, and the queue or the lyrics take the main area while open. */
  phone = $state(false);
  drawer = $state(false);
  /** On a phone only: what lies over the main area. Not kept between visits. */
  private sheet = $state<"queue" | "lyrics" | null>(null);
  /** The panel that shows: the queue or the lyrics, one at a time. */
  get panel(): "queue" | "lyrics" | null { return this.phone ? this.sheet : this.ui.queueOpen ? "queue" : this.ui.lyricsOpen ? "lyrics" : null; }
  /** The tab of the queue's panel. Isolation is only there while an Atmos song plays. */
  queueTab = $state<"queue" | "isolate">("queue");
  /** Shows the Isolation tab, or closes it when it shows. */
  toggleIsolate() {
    if (this.panel === "queue" && this.queueTab === "isolate") { this.queueTab = "queue"; return; }
    this.queueTab = "isolate";
    if (this.panel !== "queue") this.togglePanel("queue");
  }
  private kept: SettingsTab | null = null;

  constructor() {
    const narrow = matchMedia("(max-width: 700px)"); // the same width as in the styles
    this.phone = narrow.matches;
    narrow.addEventListener("change", () => { this.phone = narrow.matches; this.drawer = false; });
    $effect.root(() => {
      $effect(() => { const j = JSON.stringify(this.ui); try { localStorage.setItem(KEY, j); } catch {} });
    });
    // where the user was (page, history, settings page and tab) comes back after a reload
    persist("dreepy.nav", () => ({ view: this.view, stack: this.stack, ahead: this.ahead, settings: this.standalone ? this.kept : this.settings, eqTab: this.eq.tab, mainPage: this.main.page }),
      (v) => {
        if (v.view?.kind) this.view = v.view;
        if (Array.isArray(v.stack)) this.stack = v.stack;
        if (Array.isArray(v.ahead)) this.ahead = v.ahead;
        this.settings = v.settings === "library" || v.settings === "equalizer" || v.settings === "main" ? v.settings : null;
        if (v.eqTab === "preview" || v.eqTab === "peq" || v.eqTab === "ear") this.eq.tab = v.eqTab;
        this.main.page = mainPage(v.mainPage);
      });
    // the extension's Settings button opens the page here
    if (location.hash === "#extension") {
      this.settings = "main";
      this.main.page = "gear";
      history.replaceState(null, "", location.pathname);
    }
    // back from "Needs the music player" (core/places.svelte.ts openPlayer)
    const to = location.hash.slice(1);
    if (to === "visualiser") { this.openVisualiser(); history.replaceState(null, "", location.pathname); }
    else if (to === "ear" || to === "spatial" || to === "advanced" || to === "lab" || to === "library") {
      if (to === "ear") { this.eq.tab = "ear"; this.settings = "equalizer"; }
      else if (to === "library") this.settings = "library";
      else { this.main.page = to; this.settings = "main"; }
      history.replaceState(null, "", location.pathname);
    }
  }
  /** /settings: the player keeps the page it was left on (this page does not save its own). */
  enterStandalone() { this.kept = this.settings; this.standalone = true; }
  /** Show a settings page in the Settings window, as it was left. */
  openTab(t: SettingsTab) { theatre.close(); this.settings = t; this.drawer = false; this.went++; }
  /** For the player bar buttons: open a settings page as it was left, or leave it when it is already shown.
   *  "main" means the Sound page. */
  toggleTab(t: SettingsTab) {
    const main = t === "main";
    if (this.settings === t && (!main || this.main.page === "sound")) this.settings = null;
    else { if (main) this.main.page = "sound"; this.openTab(t); }
  }
  /** The settings at the choice of the sidebar visualiser. */
  openVisualiser() { this.main.page = "visualiser"; this.toVis = true; this.openTab("main"); }
  /** The panel on the right: the queue or the lyrics, one at a time. The button of the one that shows closes it. */
  togglePanel(p: "queue" | "lyrics") {
    const open = this.panel !== p || (this.phone && !!this.settings);
    if (this.phone) { this.sheet = open ? p : null; this.settings = null; this.drawer = false; return; }
    this.ui.queueOpen = open && p === "queue";
    this.ui.lyricsOpen = open && p === "lyrics";
  }
  go(v: View) {
    theatre.close(); // going somewhere leaves it, as in Hummingbird
    this.menu = null;
    this.went++;
    this.settings = null; // leave the settings
    this.sheet = null;
    this.drawer = false;
    if (JSON.stringify(v) === JSON.stringify(this.view)) return;
    this.stack.push(this.view);
    if (this.stack.length > 50) this.stack.shift();
    this.ahead = [];
    this.view = v;
  }
  back() {
    if (theatre.open) return theatre.close();
    if (this.settings) { this.settings = null; return; }
    const v = this.stack.pop();
    if (v) { this.ahead.push(this.view); this.view = v; }
  }
  /** The Spatial audio view: the badge in the player bar opens it, and closes it when it shows. */
  toggleSpatial() {
    if (this.view.kind !== "spatial") this.go({ kind: "spatial" });
    else if (this.settings) this.settings = null;
    else this.closeSpatial();
  }
  closeSpatial() { if (this.stack.length) this.back(); else this.view = { kind: "albums" }; }
  forward() {
    if (theatre.open) return;
    const v = this.ahead.pop();
    if (v) { this.stack.push(this.view); this.view = v; }
  }
  /** Escape on a settings page: a running flow stops first, the next Escape leaves the page.
   *  Text fields and drop-downs keep Escape; a slider or a check box does not use it. */
  escape(e: KeyboardEvent) {
    if (e.key !== "Escape" || e.defaultPrevented || this.searchOpen || this.addTo || this.menu || this.confirm) return;
    if ((e.target as HTMLElement).closest?.("select, textarea, input:not([type=range], [type=checkbox])")) return;
    e.preventDefault();
    if (this.stop) this.stop();
    else if (!this.standalone) this.settings = null;
  }
  /** Lets Escape stop a flow while `on` is true; call it from an $effect: `$effect(() => nav.stopWith(running, cancel))`. */
  stopWith(on: boolean, fn: () => void) {
    if (!on) return;
    this.stop = fn;
    return () => { if (this.stop === fn) this.stop = null; };
  }
  /** Drop a view that no longer exists from the history. */
  forget(test: (v: View) => boolean) {
    this.stack = this.stack.filter((v) => !test(v));
    this.ahead = this.ahead.filter((v) => !test(v));
    if (test(this.view)) this.view = this.stack.pop() ?? { kind: "albums" };
  }
  openMenu(e: MouseEvent, items: Menu) {
    e.preventDefault();
    e.stopPropagation();
    this.popover = null;
    this.menu = { x: e.clientX, y: e.clientY, items };
  }
  /** Same menu, under the button that was clicked. */
  openMenuAt(e: MouseEvent, items: Menu) {
    e.stopPropagation();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    this.menu = { x: r.left, y: r.bottom + 4, items };
  }
}
export const nav = new Nav();

/** Scroll positions by page, so Back returns to the same place. */
export const scrollMemo = new Map<string, number>();

export function fmtTime(sec: number, pad = false): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = String(s % 60).padStart(2, "0");
  if (h) return `${h}:${String(m).padStart(2, "0")}:${r}`;
  return `${pad ? String(m).padStart(2, "0") : m}:${r}`;
}
export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
