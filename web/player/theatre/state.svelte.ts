// Theatre mode's state: open or not, its own two panel switches, the browser's full screen and the history entry Back leaves it by.
// Theatre.svelte draws it, above whatever page is shown.
import { tick } from "svelte";
import { host } from "../../core/host";

class Theatre {
  open = $state(false);
  /** As in Hummingbird (src/ui/models.rs): their own, kept while the app runs. */
  queue = $state(false);
  lyrics = $state(true);
  private full = false; // the full screen is ours
  private opener: HTMLElement | null = null;

  constructor() {
    if (typeof window === "undefined") return;
    addEventListener("popstate", () => { if (this.open && !history.state?.theatre) this.leave(); });
    document.addEventListener("fullscreenchange", () => {
      if (this.full && !document.fullscreenElement) { this.full = false; this.close(); }
    });
  }

  show(): void {
    if (this.open) return;
    const was = document.activeElement;
    // focus goes back to where the keyboard was; a button clicked with the mouse does not get it, so Space still plays
    this.opener = was instanceof HTMLElement && was.matches(":focus-visible") ? was : null;
    this.open = true;
    history.pushState({ theatre: true }, "");
    void this.enterFull();
  }
  close(): void {
    if (!this.open) return;
    this.leave();
    if (history.state?.theatre) history.back();
  }
  toggle(): void { if (this.open) this.close(); else this.show(); }

  /** Refused, or not there (an iPhone): theatre mode fills the window. */
  private async enterFull(): Promise<void> {
    const el = document.documentElement;
    if (host.app) return; // Android's WebView leaves full screen at once, which would close theatre mode: the app hides the bars itself
    if (!el.requestFullscreen || document.fullscreenElement === el) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen(); // the 3D view's: theatre mode would be outside it
      await el.requestFullscreen();
      this.full = true;
      if (!this.open) this.leave();
    } catch {}
  }
  private leave(): void {
    this.open = false;
    if (this.full) { this.full = false; if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); }
    const o = this.opener;
    this.opener = null;
    if (o) void tick().then(() => { if (o.isConnected) o.focus(); });
  }
}
export const theatre = new Theatre();
