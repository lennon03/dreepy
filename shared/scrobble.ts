// When a song counts as played (Last.fm's rule): longer than 30 s, and heard for half its length or 4 minutes, whichever comes first.
// Only what was really heard counts, so skipping ahead does not. Pure: the app calls tick() about once a second.
export interface PlayState { id: number | null; playing: boolean; timeSec: number; durationSec: number; nowMs: number }
export type PlayEvent = { type: "start" } | { type: "scrobble"; startedAt: number };

export const MIN_LENGTH_SEC = 30, MAX_HEARD_SEC = 240;

export class PlayTracker {
  private id: number | null = null;
  private time = 0;
  private now = 0;
  private heard = 0;
  private startedAt = 0; // epoch seconds; 0 = not started
  private done = false;

  tick(s: PlayState): PlayEvent[] {
    const out: PlayEvent[] = [];
    // another song, or the same one again after it ended
    const again = s.id === this.id && s.timeSec < 3 && this.time > s.durationSec - 3 && s.durationSec > MIN_LENGTH_SEC;
    if (s.id !== this.id || again) { this.id = s.id; this.heard = 0; this.startedAt = 0; this.done = false; this.time = s.timeSec; this.now = s.nowMs; }
    const moved = s.timeSec - this.time, passed = (s.nowMs - this.now) / 1000;
    this.time = s.timeSec;
    this.now = s.nowMs;
    if (s.id === null || !s.playing) return out;
    if (!this.startedAt) { this.startedAt = Math.floor(s.nowMs / 1000); out.push({ type: "start" }); }
    if (moved > 0 && moved <= passed + 1) this.heard += moved; // more than the clock: the position was moved by hand
    if (!this.done && s.durationSec > MIN_LENGTH_SEC && this.heard >= Math.min(s.durationSec / 2, MAX_HEARD_SEC)) {
      this.done = true;
      out.push({ type: "scrobble", startedAt: this.startedAt });
    }
    return out;
  }
}
