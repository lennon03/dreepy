// The levels of the song that plays, read once for everyone who shows them (the Spatial audio view and the Isolation tab): one worker and
// one frame loop, which run only while somebody looks.
import { theatre } from "../theatre/state.svelte";
import { untrack } from "svelte";
import { player } from "../../core";
import { isWide } from "../../../shared/spatial/config";
import { reduced } from "../../motion";
import { Display } from "./display";
import { Feed } from "./feed";
import { due } from "./rate";

const WAIT_MS = 250, SETTLED = 0.002;

class Monitor {
  readonly display = new Display();
  /** The song's objects, a bit each. */
  known = $state(0);
  /** The objects that made a sound so far. */
  heard = $state(0);
  /** The objects that are placed in the room rather than on a speaker. */
  loose = $state(0);
  error = $state<string | null>(null);
  /** The song's data for this moment is not there yet. */
  waiting = $state(false);
  private feed: Feed | null = null;
  private lookers = new Set<(d: Display) => void>();
  private raf = 0;
  private last = 0; // the last picture
  private seen = 0; // the last animation frame, and the gaps between them
  private gaps: number[] = [];
  private since = 0;
  private touched = false;
  private still = matchMedia("(prefers-reduced-motion: reduce)");

  /** Calls `draw` on every frame with something new. Returns the way to stop. */
  look(draw: (d: Display) => void): () => void { return untrack(() => this.start(draw)); } // an effect that looks does not start over with each song
  private start(draw: (d: Display) => void): () => void {
    this.lookers.add(draw);
    if (!this.feed) {
      this.display.restart();
      this.feed = new Feed(this.display);
      this.feed.onwake = this.wake;
      this.feed.onerror = (m) => { this.error = m; };
      this.known = this.heard = this.loose = this.last = this.since = 0;
      this.waiting = false;
      this.feed.follow(player.current);
    }
    this.wake();
    return () => {
      this.lookers.delete(draw);
      if (this.lookers.size) return;
      cancelAnimationFrame(this.raf);
      this.raf = this.seen = 0;
      this.feed?.stop();
      this.feed = null;
    };
  }
  /** The song that plays; again when it starts, since its file may have been closed to the page until then. */
  follow(): void { this.feed?.follow(player.current); }
  wake = (): void => { if (this.feed && !this.raf) this.raf = requestAnimationFrame(this.frame); };
  /** Draws once more without moving on: something else changed. (After a turn of the eye, `wake` is enough.) */
  redraw(): void { untrack(() => { for (const f of this.lookers) f(this.display); }); } // an effect that asks must not come to depend on what the drawing reads
  /** Something small changed, under the pointer: the next frame shows it, also at rest, and adds no picture of its own. */
  touch(): void { this.touched = true; this.wake(); }

  private frame = (now: number): void => {
    this.raf = 0;
    if (!this.feed) return;
    if (theatre.open) return this.wake(); // covered: nothing is drawn
    if (this.seen) { this.gaps.push(now - this.seen); if (this.gaps.length > 30) this.gaps.shift(); }
    this.seen = now;
    // on a fast display not every frame is drawn; while the eye turns, every one
    if (this.last && !this.display.eye.moving && !due(this.gaps, now - this.last)) return this.wake();
    this.display.reduced = this.still.matches || reduced();
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0.016, change = this.feed.step(dt), turning = this.display.eye.step(dt, this.display.reduced);
    if (this.feed.known !== this.known) this.known = this.feed.known;
    if (this.feed.heard !== this.heard) this.heard = this.feed.heard;
    const render = player.spatialPlay?.render, loose = this.feed.loose(!!render && isWide(render));
    if (loose !== this.loose) this.loose = loose;
    this.last = now;
    if (change < 0) { this.since ||= now; if (turning || this.touched) this.redraw(); } else { this.since = 0; this.waiting = false; this.redraw(); }
    this.touched = false;
    if (this.since && now - this.since > WAIT_MS) this.waiting = true;
    if (player.playing || change > SETTLED || turning || (this.since && !this.waiting)) this.wake();
    else this.last = this.seen = 0; // at rest until something new comes
  };
}
export const monitor = new Monitor();
