// The phone shell's own state: which tab, what lies over the library, and Back. Detail pages and settings pages stay in the shared
// `nav` (player/nav.svelte.ts), so every link of the shared components works; this only adds what the web has no word for.
import { untrack } from "svelte";
import { player } from "../../core";
import { persist } from "../../core/persist.svelte";
import { nav, type View } from "../../player/nav.svelte";
import { TABS, VIEWS, type Tab } from "./layout";

class Shell {
  tab = $state<Tab>("tracks");
  /** Now Playing is open. */
  now = $state(false);
  /** The queue is pulled up over Now Playing. */
  queue = $state(false);
  /** Lyrics in the cover's place. */
  lyrics = $state(false);
  /** The settings list is open (under the settings page, when one shows). */
  settings = $state(false);
  /** A page of the guide, when it is open. */
  guide = $state<string | null>(null);
  /** The settings were opened from Now Playing: Back returns there. */
  private fromNow = false;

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
    persist("dreepy.shell", () => ({ tab: this.tab }), (v) => { if (TABS.some((t) => t.id === v.tab)) this.tab = v.tab; });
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
    $effect(() => { if (!player.current) this.now = this.queue = false; });
  }

  private panel(panel: "queue" | "lyrics") {
    nav.togglePanel(panel); // shut it there, so that asking again is seen
    if (nav.view.kind === "spatial") nav.closeSpatial();
    this.now = true;
    if (panel === "queue") this.queue = true;
    else this.lyrics = true;
  }

  private asked() {
    this.guide = null;
    this.queue = false;
    if (nav.settings) {
      if (this.now) this.fromNow = true;
      this.now = false;
      return;
    }
    this.fromNow = false;
    this.settings = false;
    const place = VIEWS[nav.view.kind];
    if (place.at === "tab") this.tab = place.tab;
    this.now = place.at === "player";
  }

  /** The sound settings, from Now Playing: the Sound page, with the settings list under it. */
  openSound() {
    this.settings = true;
    nav.main.page = "sound"; // not through SettingsPages.svelte: tsc knows no named exports of a component
    nav.openTab("main");
  }

  closeNow() {
    this.queue = false;
    this.now = false;
    if (nav.view.kind === "spatial") nav.closeSpatial();
  }

  /** Closes the top-most thing (the back buttons; Android's Back). False: nothing was open. */
  back(): boolean {
    if (nav.menu || nav.popover || nav.confirm) nav.menu = nav.popover = nav.confirm = null;
    else if (nav.searchOpen) nav.searchOpen = false;
    else if (nav.addTo) nav.addTo = null;
    else if (this.queue) this.queue = false;
    else if (this.now && nav.view.kind === "spatial") nav.closeSpatial();
    else if (this.now) this.now = false;
    else if (this.guide !== null) this.guide = null;
    else if (nav.settings) {
      nav.settings = null;
      if (this.fromNow) { this.fromNow = false; this.settings = false; this.now = true; }
    } else if (this.settings) this.settings = false;
    else if (this.detail) { if (nav.stack.length) nav.back(); else nav.view = { kind: "albums" }; }
    else return false;
    return true;
  }
}
export const ui = new Shell();
