// The phone shell's own state: which tab, what lies over the library, and Back. Detail pages and settings pages stay in the shared
// `nav` (player/nav.svelte.ts), so every link of the shared components works; this only adds what the web has no word for.
import { untrack } from "svelte";
import { player } from "../../core";
import { persist } from "../../core/persist.svelte";
import { current, openEntry } from "../../eq/entries";
import { nav, type View } from "../../player/nav.svelte";
import { theatre } from "../../player/theatre/state.svelte";
import { isList, VIEWS, type List } from "./layout";
import type { Track } from "../../../shared/types";

const HISTORY = 200;

class Shell {
  /** The library's list that shows; null: its front page. */
  list = $state<List | null>(null);
  /** The groups opened inside that list (a genre; the folders on the way down). */
  inside = $state.raw<string[]>([]);
  /** Each list's density (zoom.ts) and sort, as chosen. */
  zoom = $state.raw<Record<string, number>>({});
  sorts = $state.raw<Record<string, { by: string; desc: boolean }>>({});
  /** A density picked in the menu, for one list. */
  zoomAsk = $state.raw<{ view: string; to: number } | null>(null);
  /** Selecting: what is picked, with its songs. */
  selected = $state.raw<Map<string, () => Track[]> | null>(null);
  /** The search over the queue ("Add songs to queue"). */
  adding = $state(false);
  /** What was played this session, oldest first. */
  history = $state.raw<Track[]>([]);
  /** No blur behind the floating parts: solid fills, for a phone that lags. */
  solid = $state(false);
  /** Every animation in about half the time. */
  fast = $state(false);
  /** Now Playing is open. */
  now = $state(false);
  /** The queue is pulled up over Now Playing. */
  queue = $state(false);
  /** Lyrics in the cover's place. */
  lyrics = $state(false);
  /** A page of the guide, when it is open. */
  guide = $state<string | null>(null);
  /** The Sync screen is open. */
  sync = $state(false);
  /** A playlist page is editing its songs. */
  editing = $state(false);
  /** The search's text and filter, kept for the way back from a result. */
  query = $state("");
  filter = $state<"tracks" | "albums" | "artists" | "playlists" | null>(null);
  /** The history's depth at a page opened from the search: Back from it returns to the search. */
  private found = 0;
  /** The settings or the search were opened from Now Playing: Back returns there. */
  private fromNow = false;
  /** The settings page they were entered at; null: not in the settings. */
  private entry: string | null = null;
  private searchFromNow = false;
  /** The queue was opened from elsewhere than Now Playing: Back closes both. */
  private queueOnly = false;
  /** The cover's colours behind Now Playing. */
  backdrop = $state(true);
  /** How the player's seek area looks: the song's loudness as bars, or a thin line (then no levels are worked out). */
  seek = $state<"bars" | "line">("bars");

  /** The view under Now Playing: the Spatial audio view lies over that, not under it. */
  get base(): View { return nav.view.kind === "spatial" ? (nav.stack.at(-1) ?? { kind: "albums" }) : nav.view; }
  /** The detail page that shows over the library, if any. */
  get detail(): View | null { return VIEWS[this.base.kind].at === "page" ? this.base : null; }
  get spatial() { return nav.view.kind === "spatial" && !nav.settings; }

  /** Call from a component: follows what the shared parts ask of `nav`. */
  follow() {
    // a detail page left from before a restart has no way back: start at the library
    if (this.detail && !nav.stack.length) nav.view = { kind: "albums" };
    if (nav.view.kind === "spatial" && !player.current) nav.closeSpatial();
    persist("dreepy.shell", () => ({ list: this.list, zoom: this.zoom, sorts: this.sorts, backdrop: this.backdrop, seek: this.seek, solid: this.solid, fast: this.fast }), (v) => {
      if (v.seek === "bars" || v.seek === "line") this.seek = v.seek;
      if (v.list === null || isList(v.list)) this.list = v.list ?? null;
      if (v.zoom && typeof v.zoom === "object") this.zoom = v.zoom;
      if (v.sorts && typeof v.sorts === "object") this.sorts = v.sorts;
      if (typeof v.solid === "boolean") this.solid = v.solid;
      if (typeof v.fast === "boolean") this.fast = v.fast;
      if (typeof v.backdrop === "boolean") this.backdrop = v.backdrop;
    });
    // a song goes to the history when another takes its place, if it was heard at all
    let last: Track | null = null;
    $effect(() => {
      const t = player.current, on = player.playing;
      untrack(() => {
        if (last && t?.id !== last.id && (t ? on : true)) { this.history = [...this.history, last].slice(-HISTORY); last = null; }
        if (on && t) last = t;
      });
    });
    let seen = nav.went;
    $effect(() => {
      if (nav.went === seen) return;
      seen = nav.went;
      untrack(() => this.asked());
    });
    // the shared components see a phone also on a tablet, as this is the phone's arrangement there too
    $effect(() => { if (!nav.phone) nav.phone = true; });
    // a panel they ask for (the Spatial view's Isolate button) is a part of Now Playing here
    $effect(() => {
      const panel = nav.panel;
      if (panel) untrack(() => this.panel(panel));
    });
    $effect(() => { if (!player.current) this.now = this.queue = this.adding = false; });
    // also left by the Sound page's "Music" button
    $effect(() => { if (!nav.settings) { this.entry = null; this.fromNow = false; } });
  }

  private panel(panel: "queue" | "lyrics") {
    nav.togglePanel(panel); // shut it there, so that asking again is seen
    if (nav.view.kind === "spatial") nav.closeSpatial();
    this.now = true;
    if (panel === "queue") this.queue = true;
    else this.lyrics = true;
  }

  openList(list: List | null) {
    this.list = list;
    this.inside = [];
    this.selected = null;
  }
  openInside(key: string) { this.inside = [...this.inside, key]; this.selected = null; }
  toggleSelected(key: string, tracks: () => Track[]) {
    const next = new Map(this.selected);
    if (!next.delete(key)) next.set(key, tracks);
    this.selected = next;
  }

  openSearch() {
    if (this.now) { this.searchFromNow = true; this.closeNow(); }
    if (nav.searchOpen) return;
    this.selected = null;
    this.query = "";
    this.filter = null;
    this.found = 0;
    nav.searchOpen = true;
  }

  private asked() {
    this.selected = null; // it belongs to the list that was left
    this.guide = null;
    this.sync = false;
    this.queue = this.adding = false;
    this.editing = false;
    this.searchFromNow = false;
    if (nav.searchOpen) { // a result, or a menu item over the search, goes somewhere
      nav.searchOpen = false;
      this.found = this.detail ? nav.stack.length : 0;
    }
    if (nav.settings) {
      this.entry ??= current()?.id ?? "sound";
      if (this.now) this.fromNow = true;
      this.now = false;
      return;
    }
    this.fromNow = false;
    const place = VIEWS[nav.view.kind];
    if (place.at === "list") this.openList(place.list);
    this.now = place.at === "player";
  }

  /** The settings: the Sound page (or the Loudness page, with the volume limit). */
  openSound(page: "sound" | "gear" = "sound") {
    nav.main.page = page; // not through SettingsPages.svelte: tsc knows no named exports of a component
    nav.openTab("main");
  }

  /** The bottom bar's Library: whatever lies over it is shut. */
  openLibrary() {
    // tapped on the library itself: back to its front page
    if (!nav.settings && !nav.searchOpen && !this.sync && this.guide === null && !this.now) this.openList(null);
    this.selected = null;
    this.adding = false;
    nav.menu = nav.popover = nav.confirm = null;
    nav.addTo = null;
    nav.stop?.();
    nav.settings = null;
    this.sync = this.editing = this.fromNow = this.searchFromNow = false;
    this.guide = null;
    nav.searchOpen = false;
    this.closeNow();
    if (this.detail) { nav.view = { kind: "albums" }; nav.stack = []; nav.ahead = []; }
  }

  /** The bottom bar's Queue: opens it from anywhere, and shuts it when it shows. */
  openQueue() {
    if (this.queue) { this.closeQueue(); return; }
    if (!player.current) return;
    this.queueOnly = !this.now;
    if (nav.view.kind === "spatial") nav.closeSpatial();
    this.now = this.queue = true;
  }
  closeQueue() {
    this.queue = false;
    if (this.queueOnly) this.now = false;
    this.queueOnly = false;
  }

  closeNow() {
    this.queue = this.queueOnly = this.adding = false;
    this.now = false;
    if (nav.view.kind === "spatial") nav.closeSpatial();
  }

  /** Closes the top-most thing (the back buttons; Android's Back). False: nothing was open. */
  back(): boolean {
    if (nav.menu || nav.popover || nav.confirm) nav.menu = nav.popover = nav.confirm = null;
    else if (nav.addTo) nav.addTo = null;
    else if (theatre.open) theatre.close();
    else if (this.adding) this.adding = false;
    else if (this.selected && !this.now) this.selected = null;
    else if (this.queue) this.closeQueue();
    else if (this.now && nav.view.kind === "spatial") nav.closeSpatial();
    else if (this.now) this.now = false;
    else if (nav.searchOpen) {
      this.selected = null;
      nav.searchOpen = false;
      if (this.searchFromNow) { this.searchFromNow = false; this.now = true; }
    }
    else if (this.guide !== null) this.guide = null;
    else if (this.sync) this.sync = false;
    else if (nav.settings) {
      if (nav.stop) nav.stop(); // a measurement or Set by ear stops first, as with Escape on the web
      else {
        // one step up the settings, as their back arrow goes, until the page they were entered at
        const page = current();
        if (page && page.id !== "sound" && page.id !== this.entry) openEntry(page.up ?? "sound");
        else {
          nav.settings = null;
          if (this.fromNow) { this.fromNow = false; this.now = true; }
        }
      }
    } else if (this.editing) this.editing = false;
    else if (this.detail) {
      const search = this.found > 0 && this.found === nav.stack.length;
      if (nav.stack.length) nav.back(); else nav.view = { kind: "albums" };
      if (search) { this.found = 0; nav.searchOpen = true; }
    } else if (this.inside.length) this.inside = this.inside.slice(0, -1);
    else if (this.list !== null) this.list = null;
    else return false;
    return true;
  }
}
export const ui = new Shell();
