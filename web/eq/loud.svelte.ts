// What the Volume page, the sidebar picture and the player bar show about loud (shared/loud.ts): the level now, the volume that sets
// it in this place, and how to move that volume.
import { PLAYER_MIN_DB, REFERENCE_LUFS } from "../../shared/defaults";
import { heardDb, percentOfLoud } from "../../shared/loud";
import { computeLevel, unreadSystemDb } from "../../shared/math";
import { hasPlayer } from "../../shared/mode";
import type { MathResult } from "../../shared/types";
import { api, app, player } from "../core";
import { ext, setWebVolume } from "../core/ext.svelte";
import { currentPlace, usesSystemVolume } from "../core/mode.svelte";
import { bit } from "../core/output.svelte";

/** Where no song is known (nothing plays, or the sound is another app's): one as loud as the reference, with no ceiling. */
const TYPICAL = { trackGainDb: 0, loudnessLufs: REFERENCE_LUFS };
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Sends the newest value about every 50 ms while a slider is dragged. */
function throttled(send: (v: number) => Promise<unknown>) {
  let timer: ReturnType<typeof setTimeout> | null = null, pending: number | null = null;
  return (v: number) => {
    pending = v;
    timer ??= setTimeout(() => {
      timer = null;
      if (pending !== null) send(pending).catch(() => {}); // fail soft: the readout just stays where it is
      pending = null;
    }, 50);
  };
}
const sendDb = throttled((db) => api.setSystemVolume(db));
const sendScalar = throttled((x) => api.setSystemVolumeScalar(x));

/** The system volume itself, 0..1. */
export function setSystemScalar(x: number) {
  const w = app.windowsVolume;
  if (!w.available || bit.using) return; // bit-perfect: a volume raised now would be heard only once it is over
  app.windowsVolume = { ...w, scalar: clamp(x, 0, 1) }; // at once; the server's reading confirms it
  sendScalar(clamp(x, 0, 1));
}

class Loud {
  inPlayer = $derived(hasPlayer(currentPlace()));
  /** The helper plays the song bit-perfect: no volume of ours sets how loud it is, and none can be changed. */
  direct: boolean = $derived(this.inPlayer && bit.using);
  /** The system volume while it is followed, dB; else null. */
  systemDb: number | null = $derived(usesSystemVolume() && app.windowsVolume.available ? app.windowsVolume.db : null);
  /** The tabs' own volume, where it is what sets the level. */
  private tabDb: number | null = $derived(!this.inPlayer && currentPlace() === "browser" && !usesSystemVolume() ? (ext.status?.webVolumeDb ?? null) : null);
  /** A song of ours is what is being described. */
  song: boolean = $derived(this.inPlayer && (player.testing || !!player.current));

  r: MathResult = $derived.by(() => {
    if (this.song) return app.live;
    const s = app.settings;
    return computeLevel({
      settings: this.inPlayer ? s : { ...s, playerVolumeDb: this.tabDb ?? 0 },
      windowsVolumeDb: this.systemDb ?? unreadSystemDb(s), track: TYPICAL, sampleRate: 48000, peakDb: -60, silent: app.overWarning !== null,
    });
  });

  /** The volume that the pictures move: dB under full (0). null: it is not known here. */
  volume: number | null = $derived.by(() => {
    if (this.direct) return null;
    if (this.inPlayer) return app.settings.playerVolumeDb;
    if (this.systemDb !== null) return this.systemDb - app.windowsVolume.maxDb;
    return this.tabDb;
  });
  muted: boolean = $derived((this.volume !== null && this.volume <= PLAYER_MIN_DB) || (this.systemDb !== null && app.windowsVolume.muted));
  /** What is heard against loud, dB. */
  heard: number = $derived(heardDb(app.settings, this.r));
  /** "49%", or "Muted", "Silent", "–". */
  text: string = $derived(this.direct ? "Direct" : this.volume === null ? "–" : this.muted ? "Muted" : this.r.silent ? "Silent" : `${percentOfLoud(this.heard)}%`);
  /** The text is a share of loud. */
  isShare: boolean = $derived(this.text.endsWith("%"));
  spoken: string = $derived(this.direct ? "Set the volume on your DAC or amplifier" : this.volume === null ? "Volume unknown" : this.isShare ? `${this.text} of loud` : this.text);

  setVolume(db: number) {
    if (this.volume === null || !Number.isFinite(db)) return;
    db = clamp(db, PLAYER_MIN_DB, 0);
    if (this.inPlayer) app.settings.playerVolumeDb = db;
    else if (this.systemDb !== null) {
      const w = app.windowsVolume, next = clamp(w.maxDb + db, w.minDb, w.maxDb);
      app.windowsVolume = { ...w, db: next }; // at once, so a fast drag does not use a stale level
      sendDb(next);
    } else setWebVolume(db);
  }
}
export const loud = new Loud();
