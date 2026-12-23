// Fills the Spatial audio view: the worker that decodes the song a second time (web/core/web/spatial-levels.ts) and the page's clock
// for it, or two analysers for a song without objects. It lives only while monitor.svelte.ts has somebody who looks.
import { player } from "../../core";
import { backend } from "../../core/backend";
import { engine } from "../../core/store.svelte";
import type { Track } from "../../../shared/types";
import type { LevelsReply, LevelsRequest } from "../../core/web/spatial-levels";
import { binBands, NB, NCH, POWER } from "../../../shared/spatial/levels";
import { type Display, PANS } from "./display";
import { Objects, readyAhead, Song } from "./timeline";

const KEEP = 3; // songs
// Decoding waits while the element has less than this many seconds ready: the sound comes first. Less right after a start or a seek,
// when the picture waits too.
const SAFE = 4, SAFE_SOON = 1, SOON = 3;
const FFT = 2048, BLACKMAN = 0.3046; // the analysers' window, mean square
const EVENTS = ["seeking", "seeked", "playing", "loadedmetadata"];
const songs = new Map<number, Song>(); // oldest first, kept while the app is open: coming back to a song costs nothing

export class Feed {
  /** Called when something new can be drawn. */
  onwake: () => void = () => {};
  /** The song can not be shown; null again when it can. */
  onerror: (message: string | null) => void = () => {};
  private worker: Worker | null = null;
  private song: Song | null = null;
  private track: Track | null = null;
  private job = 0;
  private asked = -1; // the job the worker has
  private objects = new Objects();
  private power = new Float64Array(NCH * NB);
  private tap: ReturnType<typeof engine.tapSong> = null;
  private left = new Float32Array(FFT / 2);
  private bins = new Float32Array(FFT / 2);
  private bands: Int8Array = new Int8Array(0);
  private mean = 0;
  private loudest = 0;
  private movedAt = 0;
  private onmove = () => { this.movedAt = performance.now(); this.tell(); this.onwake(); };
  private timer = setInterval(() => this.tell(), 250);
  constructor(private display: Display) { for (const e of EVENTS) engine.el.addEventListener(e, this.onmove); }

  /** The song that plays now. Called again when it starts to play: its file could be closed to us before. */
  follow(t: Track | null): void {
    if (t?.id === this.track?.id && (!t?.spatial || this.asked === this.job)) return;
    if (t?.id !== this.track?.id) {
      this.display.restart();
      this.song = null;
      this.mean = this.loudest = 0;
      this.power.fill(0);
    }
    this.track = t;
    this.job++;
    this.tap?.stop();
    this.tap = null;
    this.onerror(null);
    this.movedAt = performance.now();
    if (t?.spatial) void this.open(t, this.job);
    this.tell();
    this.onwake();
  }
  private async open(t: Track, job: number): Promise<void> {
    const known = songs.get(t.id);
    if (known) this.keep(t.id, known);
    let file: File;
    try { file = await backend.songFile(t.id); } catch { return; }
    if (job !== this.job) return;
    if (!this.worker) {
      this.worker = new Worker("/spatial-levels.js", { type: "module" });
      this.worker.onmessage = (e: MessageEvent<LevelsReply>) => this.take(e.data);
      this.worker.onerror = () => this.onerror("Could not load this view. Check your connection and reload the page.");
    }
    this.asked = job;
    this.send({ type: "song", job, file, have: this.song ? this.song.have.slice() : null });
    this.tell();
  }
  private keep(id: number, s: Song): void {
    this.song = s;
    songs.delete(id);
    songs.set(id, s);
    while (songs.size > KEEP) songs.delete(songs.keys().next().value!);
  }
  private send(m: LevelsRequest): void { this.worker?.postMessage(m); }
  private take(m: LevelsReply): void {
    if (m.job !== this.job || !this.track) return;
    if (m.type === "error") return this.onerror("The speakers and objects of this song could not be read.");
    if (m.type === "song") {
      if (this.song?.samples !== m.samples) this.keep(this.track.id, new Song(m.samples, m.sampleRate, m.units));
      return;
    }
    const s = this.song;
    if (!s) return;
    if (m.frames.length) s.addFrames(m.first, m.frames);
    for (const p of m.objects) s.addObjects(p.au, p.records, p.levels, p.ear);
    this.onwake();
  }

  /** The place in the song that is heard now, in seconds. */
  private clock(): number {
    return this.loaded() ? Math.max(0, engine.el.currentTime - (player.playing ? engine.outputLatency : 0)) : player.timeSec;
  }
  /** The element holds a stream and says where it is. Not before a restored song is played. */
  private loaded(): boolean { return !!engine.el.getAttribute("src") && engine.el.readyState > 0; }
  private tell(): void {
    if (!this.worker) return;
    const soon = performance.now() - this.movedAt < SOON * 1000;
    const short = player.playing && readyAhead(engine.el) < (soon ? SAFE_SOON : SAFE);
    this.send({ type: "clock", at: this.clock(), hold: short || document.hidden || !this.track?.spatial || this.asked !== this.job });
  }

  /** The song's objects, a bit each. */
  get known(): number { return this.track?.spatial ? this.song?.known ?? 0 : 0; }

  /** Those that made a sound so far. */
  get heard(): number { return this.track?.spatial ? this.song?.heard ?? 0 : 0; }

  /** Those that do not just stand on a speaker (timeline.ts), in 7.1.4 or 9.1.6. */
  loose(wide: boolean): number { return this.track?.spatial ? this.song?.loose[wide ? 1 : 0] ?? 0 : 0; }

  /** Moves the display on by `dt` seconds. Returns the largest change, or -1 while the song's data for this moment is not there. */
  step(dt: number): number {
    const { display, power, song } = this;
    if (!this.track?.spatial) {
      if (this.track) this.readStereo(dt);
      return Math.max(display.levels(power, this.loudest, dt), display.objects(null, dt));
    }
    // Hearing other parts loads the stream again, and until it is back at its place the element stands at 0. What is at 0 is not what is
    // heard: the kinds of objects there, followed, would choose again without end.
    const away = this.loaded() && Math.abs(engine.el.currentTime - player.timeSec) > 1;
    const t = this.clock(), f = song && !engine.el.seeking && !away ? song.frameAt(t) : -1;
    if (!song || f < 0) return -1;
    for (let i = 0; i < NCH * NB; i++) power[i] = POWER[song.frames[f + i]!]!;
    this.objects.seek(song, t * song.sampleRate);
    if (!player.playing) this.objects.speed.fill(0);
    return Math.max(display.levels(power, song.loudest, dt), display.objects(this.objects, dt));
  }
  // paused: the last picture stays
  private readStereo(dt: number): void {
    if (this.tap && this.tap.left.context !== engine.ctx) (this.tap = null), (this.bands = new Int8Array(0)); // the app's USB output rebuilds the graph
    this.tap ??= engine.tapSong(FFT);
    const { tap, bins, power } = this;
    if (!tap || !player.playing) return;
    if (!this.bands.length) this.bands = binBands(FFT / 2, engine.sampleRate / FFT);
    const { stage } = this.display, { left } = this;
    stage.fill(0);
    let most = 0;
    for (let c = 0; c < 2; c++) {
      (c ? tap.right : tap.left).getFloatFrequencyData(bins);
      power.fill(0, c * NB, (c + 1) * NB);
      let sum = 0;
      for (let k = 1; k < bins.length; k++) {
        const p = (2 * 10 ** (bins[k]! / 10)) / BLACKMAN, i = c * NB + this.bands[k]!;
        power[i] = power[i]! + p;
        if (!c) left[k] = p;
        else if (p + left[k]! > 0) { // where it is between the two
          const n = (Math.atan2(Math.sqrt(p), Math.sqrt(left[k]!)) / (Math.PI / 2)) * (PANS - 1), a = Math.min(PANS - 2, Math.floor(n)), b = this.bands[k]!;
          stage[a * NB + b] = stage[a * NB + b]! + (p + left[k]!) * (a + 1 - n);
          stage[(a + 1) * NB + b] = stage[(a + 1) * NB + b]! + (p + left[k]!) * (n - a);
        }
        sum += p;
      }
      most = Math.max(most, sum);
    }
    this.mean += (most - this.mean) * (1 - Math.exp(-dt));
    this.loudest = Math.max(this.loudest, this.mean);
  }

  stop(): void {
    clearInterval(this.timer);
    for (const e of EVENTS) engine.el.removeEventListener(e, this.onmove);
    this.worker?.terminate();
    this.worker = null;
    this.tap?.stop();
    this.tap = null;
    this.job++;
  }
}
