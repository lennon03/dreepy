// Last.fm scrobbling. Calls go through /api/lastfm (api/lastfm.ts), which signs them. The session key and the plays not sent yet stay in
// this browser's localStorage, outside the settings, so neither an export nor the extension ever gets them.
import { PlayTracker } from "../../shared/scrobble";
import type { Track } from "../../shared/types";
import { player } from "./store.svelte";

const KEY = "dreepy.lastfm", PENDING = "dreepy.lastfm.signin";
const MAX_KEPT = 500, BATCH = 50;
/** Last.fm is down, busy or limiting us: the plays are kept and sent later. Any other error means the request itself is bad. */
const LATER = new Set([11, 16, 29]);
const NO_SESSION = 9;

interface Play { artist: string; track: string; album?: string; albumArtist?: string; duration: number; trackNumber?: number; timestamp?: number }
interface Saved { name: string; sk: string; on: boolean; queue: Play[] }

const read = (): Saved => {
  try { return { name: "", sk: "", on: true, queue: [], ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return { name: "", sk: "", on: true, queue: [] }; }
};

class LastFm {
  /** The site's API key; null: not set up here; undefined: no answer (yet). */
  key = $state<string | null | undefined>(undefined);
  /** The question came back, with an answer or without one (no connection). */
  asked = $state(false);
  name = $state("");
  on = $state(true);
  waiting = $state(0);
  error = $state("");
  busy = $state(false);
  private saved = read();
  private sending = false;

  constructor() { this.show(); }
  private show() { this.name = this.saved.sk ? this.saved.name : ""; this.on = this.saved.on; this.waiting = this.saved.queue.length; }
  private save() { try { localStorage.setItem(KEY, JSON.stringify(this.saved)); } catch {} this.show(); }

  /** Asks the site whether Last.fm is set up. A static host without the function answers with a page or a 404. */
  async check() {
    if (this.key) return;
    try {
      const res = await fetch("/api/lastfm");
      // a server error says nothing about the setup
      if (res.status < 500) this.key = await res.json().then((d: { key?: string | null }) => d.key || null, () => null);
    } catch {} // no connection: not the same as "not set up"
    this.asked = true;
  }
  connect() {
    if (!this.key) return;
    try { sessionStorage.setItem(PENDING, "1"); } catch {}
    location.href = `https://www.last.fm/api/auth/?api_key=${encodeURIComponent(this.key)}&cb=${encodeURIComponent(`${location.origin}/player?lastfm=1`)}`;
  }
  disconnect() { this.saved = { name: "", sk: "", on: true, queue: [] }; this.error = ""; this.save(); }
  setOn(v: boolean) { this.saved.on = v; this.save(); }

  /** Back from Last.fm's sign-in page: its token becomes a session. Only when the sign-in was started here. */
  async finish() {
    const q = new URLSearchParams(location.search), token = q.get("token");
    if (!q.has("lastfm")) return;
    history.replaceState(history.state, "", location.pathname);
    let ours = false;
    try { ours = sessionStorage.getItem(PENDING) === "1"; sessionStorage.removeItem(PENDING); } catch {}
    if (!token || !ours) return;
    this.busy = true;
    const r = await this.call({ method: "session", token });
    this.busy = false;
    if (!r.sk || !r.name) { this.error = `Could not connect: ${r.message || "Last.fm said no"}`; return; }
    this.error = "";
    this.saved = { name: r.name, sk: r.sk, on: true, queue: this.saved.name === r.name ? this.saved.queue : [] };
    this.save();
    void this.flush();
  }

  private async call(body: object): Promise<{ error?: number; message?: string; name?: string; sk?: string }> {
    try {
      const res = await fetch("/api/lastfm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: true });
      // the site's key was taken away: the plays are kept, not dropped
      if (res.status === 501) { this.key = null; return { error: 11, message: "not set up on this site" }; }
      return await res.json();
    }
    catch { return { error: 11, message: "no connection" }; }
  }
  /** The session was removed on Last.fm's side: signed out here, the plays are kept for the same account. */
  private lost() { this.saved.sk = ""; this.error = "Last.fm signed you out. Connect again."; this.save(); }

  private play(t: Track, durationSec: number): Play | null {
    if (!t.title || !t.artist || t.artist === "Unknown Artist") return null;
    return { artist: t.artist, track: t.title, duration: Math.round(durationSec), ...(t.album && t.album !== "Unknown Album" ? { album: t.album } : {}),
      ...(t.albumArtist && t.albumArtist !== t.artist && t.albumArtist !== "Unknown Artist" ? { albumArtist: t.albumArtist } : {}), ...(t.trackNo ? { trackNumber: t.trackNo } : {}) };
  }
  async started(t: Track, durationSec: number) {
    const p = this.play(t, durationSec), sk = this.saved.sk;
    if (!p || !sk || !this.saved.on) return;
    const r = await this.call({ method: "now", sk, tracks: [p] });
    if (r.error === NO_SESSION && sk === this.saved.sk) this.lost();
    else if (!r.error) void this.flush();
  }
  scrobble(t: Track, durationSec: number, timestamp: number) {
    const p = this.play(t, durationSec);
    if (!p || !this.saved.sk || !this.saved.on) return;
    this.saved.queue = [...this.saved.queue, { ...p, timestamp }].slice(-MAX_KEPT);
    this.save();
    void this.flush();
  }
  async flush() {
    if (this.sending) return;
    this.sending = true;
    try {
      while (this.saved.sk && this.saved.queue.length) {
        const sk = this.saved.sk, tracks = this.saved.queue.slice(0, BATCH);
        const r = await this.call({ method: "scrobble", sk, tracks });
        if (sk !== this.saved.sk) return; // signed out or in again meanwhile
        if (r.error === NO_SESSION) return this.lost();
        if (r.error === undefined || !LATER.has(r.error)) this.saved.queue = this.saved.queue.filter((p) => !tracks.includes(p));
        this.error = r.error ? `Last.fm: ${r.message || "error " + r.error}` : "";
        this.save();
        if (r.error) return;
      }
    } finally { this.sending = false; }
  }
}
export const lastfm = new LastFm();

/** Follows the player. Loops (Set by ear), measuring and the test song are tuning, not listening. */
export function startLastfm() {
  const tracker = new PlayTracker();
  setInterval(() => {
    const t = player.testing ? null : player.current, durationSec = player.durationSec || t?.durationSec || 0;
    for (const e of tracker.tick({ id: t?.id ?? null, playing: player.playing && !player.loop && !player.measuring, timeSec: player.timeSec, durationSec, nowMs: Date.now() })) {
      if (e.type === "start") void lastfm.started(t!, durationSec);
      else lastfm.scrobble(t!, durationSec, e.startedAt);
    }
  }, 1000);
  addEventListener("online", () => void lastfm.flush());
  void lastfm.finish().then(() => lastfm.flush());
}
