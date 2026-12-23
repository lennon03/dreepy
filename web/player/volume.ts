// The player's own volume, as the player bar and theatre mode set it. Evenly spread in perceived loudness (shared/taper.ts), so most of the
// slider is the range in use; the bottom is mute. In bit-perfect the helper plays at full level, so none of this does anything.
import { PLAYER_MIN_DB } from "../../shared/defaults";
import { dbToPos, posToDb } from "../../shared/taper";
import { app } from "../core";
import { bit } from "../core/output.svelte";
import { fmtPlayerVolume } from "../eq/util";

let before = -40;
export const volume = {
  get db() { return app.settings.playerVolumeDb; },
  get muted() { return this.db <= PLAYER_MIN_DB; },
  get pos() { return dbToPos(this.db, PLAYER_MIN_DB, 0); },
  get text() { return this.muted ? "Muted" : fmtPlayerVolume(this.db); },
  set(v: number) {
    if (bit.using || !Number.isFinite(v)) return;
    v = Math.min(0, Math.max(PLAYER_MIN_DB, v));
    if (v > PLAYER_MIN_DB) before = v;
    app.settings.playerVolumeDb = v;
  },
  setPos(p: number) { this.set(posToDb(p, PLAYER_MIN_DB, 0)); },
  mute() {
    if (bit.using) return;
    if (this.muted) this.set(before);
    else { before = this.db; app.settings.playerVolumeDb = PLAYER_MIN_DB; }
  },
};
/** The wheel over the slider: 1 dB a notch. */
export const volumeWheel = (n: HTMLElement) => {
  const f = (e: WheelEvent) => { e.preventDefault(); volume.set(volume.db + (e.deltaY < 0 ? 1 : -1)); };
  n.addEventListener("wheel", f, { passive: false });
  return { destroy: () => n.removeEventListener("wheel", f) };
};
