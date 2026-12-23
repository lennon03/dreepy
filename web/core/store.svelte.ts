// Reactive client state: `app` (settings, library, Windows volume, live math) and `player` (queue + audio).
import { untrack } from "svelte";
import { DEFAULT_SETTINGS, PLAYER_MIN_DB, REFERENCE_LUFS, START_MAX_PLAYER_DB } from "../../shared/defaults";
import { activeLab } from "../../shared/loudness/config";
import { neutralLevel, originalLevel } from "../../shared/global";
import { original } from "./original.svelte";
import { computeLevel, headroomPeakDb, flatAt, unreadSystemDb } from "../../shared/math";
import { borrowLoud } from "../../shared/loud";
import { canon, contentOf, exactIds, forkBuiltin, stored, switchCutDb } from "../../shared/profiles";
import { cleanSettings, mergeSettings } from "../../shared/settings";
import { hasPlayer, syncGear as syncGearFor } from "../../shared/mode";
import { currentMode, currentPlace, usesSystemVolume } from "./mode.svelte";
import { pushSettingsToExtension } from "./extension-link";
import { startExtensionWatch } from "./ext.svelte";
import { globalMode, globalTakesOver, onGlobalStatus, settingsChangedForGlobal, startGlobal } from "./global.svelte";
import type {
  CurveInfo, Folder, LoudnessProfile, MathResult, Playlist, ScanStatus, ServerMessage, Settings, Track, WindowsVolume,
} from "../../shared/types";
import { Engine } from "./engine";
import { backend, type GainResult } from "./backend";
import { LabPlayback } from "./lab";
import { testSong } from "./testsong";
import { bit, helperAudio, outputMode, setOutputMode } from "./output.svelte";
import { heardTime, quieterThanFull, type OutputMode } from "../../shared/direct";
import { chooseDirect, direct, directDrop, directFlush, directHost, directIdle, directPlay, directVolume, engageDirect, forgetDirect, leaveDirect, restoreDirect } from "./direct.svelte";
import { mobile } from "./mobile";
import { renderOf } from "./web/spatial-sw";
import { headPeakDb, headUi, useHead } from "./head-turn.svelte";
import { chooseSpatial, ensureDefaultHead, loadHeads, onSpatialPick, spatialUi } from "./spatial-state.svelte";
import { onSpatialChange, setSpatialMode, targetRender } from "./web/spatial-mode";
import { needsRenderSwitch, needsSpatialGain, spatialGain, loadPeakDb } from "../../shared/spatial/config";
import type { Solo, SpatialRender } from "../../shared/openjoc";

export const engine = new Engine();
useHead(engine);
const lab = new LabPlayback(engine);
/** The test song is made at the reference loudness, so it counts as a song with no gain to apply. */
const TEST_TRACK = { trackGainDb: 0 };
let sampleRate = $state(48000);
let spatialTick = $state(0); // counts the changes of the Atmos render (a head model downloaded)

/** Direct to DAC is in use here: chosen, in the player, not on a phone. */
const directWanted = () => bit.direct && !mobile && hasPlayer(currentPlace());
/** What was heard last was quieter than a file at full level: bit-perfect asks before it starts (the guard). */
let quieter = ((): boolean => { try { return localStorage.getItem("dreepy.quieter") === "1"; } catch { return false; } })(); // kept over a reload
function setQuieter(q: boolean) {
  if (q === quieter) return;
  quieter = q;
  try { localStorage.setItem("dreepy.quieter", q ? "1" : "0"); } catch {}
}

/** Creates the audio chain (user gesture). Gains are set at their final values while the output is silent. */
function startEngine() {
  if (directWanted()) chooseDirect(); // before the chain: it must never reach the speakers
  // while the helper plays, the browser must not take the sound output again (the chain is still made, within a click)
  if (player.viaHelper && engine.ready) return;
  engine.start(app.audio);
  if (player.viaHelper) engine.sleep();
  if (sampleRate !== engine.sampleRate) {
    sampleRate = engine.sampleRate;
    engine.applyDirect(app.audio);
  }
}

/**
 * Loudness lab (experimental, off unless the setting is on): while the song's profile is known, iso-static and up use its
 * ISO 226-weighted loudness for the static gain instead of the measured one. The profile belongs to one song (by id).
 */
function labTrack(t: Track | null): Track | null {
  const mode = activeLab(app.settings)?.mode ?? "off", p = player.labProfile;
  if (!t || mode === "off" || !p || p.id !== t.id || !(p.profile.isoLufs > -70)) return t;
  return { ...t, trackGainDb: Math.round((REFERENCE_LUFS - p.profile.isoLufs) * 100) / 100, loudnessLufs: p.profile.isoLufs };
}

/**
 * An Atmos song plays with the gain it was given when it was loaded (the player's `spatialPlay`), whatever the library says by now:
 * the gain never changes while a song plays, so a measure that finishes meanwhile applies from the next play.
 */
function spatialTrack(t: Track | null): Track | null {
  const p = player.spatialPlay;
  return t && p && p.id === t.id ? { ...t, trackGainDb: p.gainDb } : t;
}

/** The song could not be read because the browser wants a click first: not a failure of the song. */
const noAccess = (e: unknown) => (e as Error | null)?.name === "NoAccess";

const NO_VOLUME: WindowsVolume = { available: false, db: 0, scalar: 0, muted: false, minDb: -60, maxDb: 0 };

class App {
  ready = $state(false);
  error = $state<string | null>(null);
  settings = $state<Settings>(structuredClone(DEFAULT_SETTINGS));
  /** The last volume message, as it came. It only counts while the system volume is followed (mode.svelte.ts). */
  private rawVolume = $state<WindowsVolume>(NO_VOLUME);
  /** The system volume the app uses: the real one (while it is followed), else "not available". Assignable (an optimistic value while dragging). */
  get windowsVolume(): WindowsVolume { return usesSystemVolume() && !direct.shifted ? this.rawVolume : NO_VOLUME; }
  /** The system volume as the helper reads it, whether it is followed or not. */
  get systemReading(): WindowsVolume { return this.rawVolume; }
  set windowsVolume(v: WindowsVolume) { this.rawVolume = v; }
  scan = $state<ScanStatus>({ running: false, done: 0, total: 0, error: null });
  folders = $state<Folder[]>([]);
  tracks = $state<Track[]>([]);
  playlists = $state<Playlist[]>([]);
  curves = $state<CurveInfo[]>([]);
  /** The profile the built-in one was just forked into (an edit of it), until the user switches by hand. */
  forked = $state<string | null>(null);

  /** The system volume in % when it is over the warning (the sound is cut and the red icon shows), else null. At the warning itself it is fine. */
  overWarning: number | null = $derived.by(() => {
    const w = this.windowsVolume, pct = Math.round(w.scalar * 100);
    return w.available && !w.muted && pct > this.settings.volumeWarnPercent ? pct : null;
  });

  /** The player's convolution is in its chain (brir.svelte.ts). */
  convolving = $state(false);

  /** The peak headroom is kept for, dBFS. The song's is the one known when it was loaded (`playPeak`): one found later counts from the next play. */
  peakDb: number = $derived.by(() => {
    const p = player.playPeak, lab = activeLab(this.settings)?.mode;
    if (player.testing || !p || p.id !== player.current?.id) return 0;
    return headroomPeakDb(p.db, { labGain: lab === "dynamic" || lab === "hybrid", convolution: this.convolving && !player.forHeadphones, solo: !!player.solo, multichannel: p.multichannel });
  });

  /** What the audio chain is using now. */
  live: MathResult = $derived.by(() =>
    computeLevel(
      {
        // no cap while the range is measured, or it could never be raised
        // hybrid: the lab's adaptive EQ stands in for the volume groups while the song's profile is known
        settings: activeLab(this.settings)?.mode === "hybrid" && !!player.labProfile && player.labProfile.id === player.current?.id ? { ...this.settings, volumeEqEnabled: false } : this.settings,
        noCap: player.measuring,
        silent: this.overWarning !== null,
        // Direct to DAC: the device is taken for itself, so no system volume is between Dreepy and the DAC
        windowsVolumeDb: direct.shifted ? 0 : this.windowsVolume.available ? this.windowsVolume.db : unreadSystemDb(this.settings),
        track: player.testing ? TEST_TRACK : labTrack(spatialTrack(player.current)),
        sampleRate,
        peakDb: this.peakDb,
      },
      player.boostOverride,
    ),
  );

  /** All system sound is really applying: the helper's own EQ and gain are on everything this app plays, so its own chain is neutral (the settings stay). */
  globalNeutral: boolean = $derived(globalTakesOver() && !direct.shifted); // (an exclusive device goes past Equalizer APO)

  /** What the audio chain is given: `live`, or the neutral chain while all system sound is active (player volume stays). In "Already
   * evened out" the helper leaves the loudness alone, so the song's ReplayGain stays here, up to what cannot clip. */
  audio: MathResult = $derived.by(() => {
    if (!this.globalNeutral) return original.held ? originalLevel(this.live) : this.live;
    const songGain = globalMode.status?.loudness === false ? Math.min(this.live.replayGainDb - this.settings.preampDb, -this.live.playerVolumeDb) : 0;
    return neutralLevel(this.live, songGain);
  });
}

export const app = new App();
/** The output analyser for the visualiser; null until the first play starts the audio graph. */
export const getAnalyser = () => engine.analyser;

// ---------- Library refresh ----------
export async function refreshFolders() { app.folders = await backend.getFolders(); }
export async function refreshTracks() { app.tracks = await backend.getTracks(); }
export async function refreshPlaylists() { app.playlists = await backend.getPlaylists(); }
export async function refreshCurves() { app.curves = await backend.getCurves(); }
export async function refreshLibrary() {
  const r = await Promise.allSettled([refreshFolders(), refreshTracks(), refreshPlaylists()]);
  const bad = r.find((x) => x.status === "rejected") as PromiseRejectedResult | undefined;
  if (bad) app.error = String(bad.reason?.message ?? bad.reason);
}

// ---------- Settings save ----------
let settingsLoaded = false;
let lastSaved = "";
let saveTimer: ReturnType<typeof setTimeout> | null = null;

async function saveNow(keepalive = false) {
  if (!settingsLoaded) return;
  const json = JSON.stringify(app.settings);
  if (json === lastSaved) return;
  lastSaved = json;
  try {
    const s = JSON.parse(json) as Settings;
    keepExact(exactIds(s));
    await backend.putSettings(stored(s), keepalive);
  } catch (e) {
    lastSaved = ""; // try again on the next change
    app.error = `Could not save settings: ${(e as Error).message}`;
  }
}
export function flushSettings() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  return saveNow(true);
}

async function loadSettings(): Promise<boolean> {
  try {
    const raw = await backend.getSettings(), s = cleanSettings(raw, oldExactIds());
    if (raw === undefined) app.error = "Your saved settings are damaged. Dreepy starts with the defaults.";
    s.playerVolumeDb = START_MAX_PLAYER_DB;
    app.settings = s;
    lastSaved = JSON.stringify(s);
    settingsLoaded = true;
    return true;
  } catch (e) {
    app.error = `Could not load settings: ${(e as Error).message}`;
    return false;
  }
}

/** The head model of settings that came from elsewhere is read or fetched, and the Atmos song that plays follows. */
function followHead(was: SpatialRender | undefined) {
  if (app.settings.spatialMode !== was) void loadHeads(app.settings).then(() => chooseSpatial(app.settings, app.settings.spatialMode!));
}

/**
 * Another window saved its settings: they are taken over, except what was changed here and is not saved yet. The player volume is each
 * window's own. Nothing is saved for it, also not what this window has to see differently (syncGear), so two windows never answer each other.
 */
function adoptSettings(raw: unknown) {
  if (!settingsLoaded) return;
  const mine = $state.snapshot(app.settings) as Settings, theirs = { ...cleanSettings(raw, oldExactIds()), playerVolumeDb: mine.playerVolumeDb };
  syncGear(theirs);
  const next = mergeSettings(lastSaved ? JSON.parse(lastSaved) : {}, mine, theirs);
  lastSaved = JSON.stringify(theirs);
  if (JSON.stringify(next) === JSON.stringify(mine)) return;
  if (next.profileId !== mine.profileId) app.forked = null;
  app.settings = next;
  followHead(mine.spatialMode);
}

/** All settings are replaced (an import). Stored first: when that fails it throws, and nothing has changed. */
export async function replaceSettings(next: Settings): Promise<void> {
  const was = app.settings.spatialMode;
  await backend.putSettings(stored(next));
  keepExact(exactIds(next));
  takenBack = null;
  app.forked = player.boostOverride = null;
  app.settings = next;
  lastSaved = JSON.stringify(next);
  syncGear();
  followHead(was);
}

// ---------- Gear and the system volume ----------
// Exact gear specs need the system volume. While it is not read the gear is "estimated" and marked to be exact again (shared/mode.ts
// syncGear). Older versions keep those marks as a list beside the settings: it is read on loading and written with every save.
const EXACT = "dreepy.exactGear";
const oldExactIds = (): string[] => { try { const v = JSON.parse(localStorage.getItem(EXACT) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; } };
const keepExact = (ids: string[]) => { try { localStorage.setItem(EXACT, JSON.stringify(ids)); } catch {} };
/** Makes the gear estimated or exact, by whether the system volume is read now. After the settings are loaded. Call it before anything that builds a table from the gear. */
export function syncGear(s: Settings = app.settings): void {
  if (settingsLoaded) syncGearFor(usesSystemVolume(), s);
}

// ---------- Profiles ----------
/** What switching has taken off the player volume since the profile `id` was left, while the volume stays as left here. */
let takenBack: { id: string; by: number; volume: number } | null = null;
const cents = (db: number) => Math.round(db * 100) / 100;

/**
 * Every change of the profile in use goes through this. The player is silent while everything changes (no click, and nothing of the old
 * profile on the new one), and what would make it a blast comes off the player volume (switchCutDb); going back gives it back.
 * Where there is no player volume, a profile without its own loud takes the one in use (borrowLoud).
 */
export async function changeProfile(change: (s: Settings) => void): Promise<void> {
  if (engine.ready) await engine.hold();
  const s = app.settings, from = $state.snapshot(s) as Settings, cap = app.live.capCutDb;
  app.forked = player.boostOverride = null;
  change(s);
  syncGear();
  if (!hasPlayer(currentPlace()) && from.profileId !== s.profileId) {
    borrowLoud(from, s, usesSystemVolume() && app.windowsVolume.available ? app.windowsVolume.db : undefined);
  }
  if (takenBack && takenBack.volume !== s.playerVolumeDb) takenBack = null;
  if (takenBack && s.profileId === takenBack.id && from.profileId !== s.profileId) {
    s.playerVolumeDb = cents(s.playerVolumeDb - takenBack.by);
    takenBack = null;
  } else if (hasPlayer(currentPlace()) && canon(contentOf(from)) !== canon(contentOf($state.snapshot(s) as Settings))) {
    const volume = cents(Math.max(PLAYER_MIN_DB, s.playerVolumeDb + switchCutDb(from, s, cap, direct.shifted)));
    if (volume < s.playerVolumeDb) {
      takenBack = { id: takenBack?.id ?? from.profileId, by: (takenBack?.by ?? 0) + volume - s.playerVolumeDb, volume };
      s.playerVolumeDb = volume;
    }
  }
  if (!engine.ready) return;
  engine.applyDirect(app.audio);
  if (player.playing || player.testing) engine.release(app.audio);
}

// ---------- Pushed messages (from the web backend) ----------
function onMessage(m: ServerMessage) {
  if (m.type === "windowsVolume") app.windowsVolume = m.volume;
  else if (m.type === "global") onGlobalStatus(m.status);
  else if (m.type === "scan") {
    const was = app.scan.running;
    app.scan = m.status;
    if (was && !m.status.running) void refreshLibrary();
  } else if (m.type === "settings") adoptSettings(m.settings);
  else if (m.type === "curves") void refreshCurves().catch(() => {});
}
function onReconnect() {
  if (app.ready) { void refreshLibrary(); void refreshCurves().catch(() => {}); startGlobal(() => app.settings); } // we may have missed changes
}

// ---------- Player ----------
const loopOk = (l: { startSec: number; endSec: number } | null) =>
  l && Number.isFinite(l.startSec) && Number.isFinite(l.endSec) && l.endSec > l.startSec;

class Player {
  queue = $state<Track[]>([]);
  index = $state(-1);
  current: Track | null = $derived(this.queue[this.index] ?? null);
  playing = $state(false);
  /** The song is an Atmos one rendered for headphones: no convolution on top. */
  forHeadphones = $state(false);
  timeSec = $state(0);
  durationSec = $state(0);
  shuffle = $state(false);
  repeat = $state<"off" | "all" | "one">("off");
  loop = $state<{ startSec: number; endSec: number } | null>(null);
  boostOverride = $state<Record<string, number> | null>(null);
  testing = $state(false); // the test song is playing instead of the queue
  measuring = $state(false); // "My range" is being measured
  gaining = $state(false); // the song has no gain: its loudness is measured before it plays
  measured = $state<Record<number, number>>({}); // the Atmos songs being measured in the background, 0..1 each
  labProfile = $state<{ id: number; profile: LoudnessProfile } | null>(null); // the loudness lab's profile of the song that plays; only fetched while the lab is on

  /** The Atmos song that plays: the render it was loaded in and the gain it plays with (provisional until its render is measured). Web only. */
  spatialPlay = $state<{ id: number; render: SpatialRender; gainDb: number } | null>(null);
  /** The peak of the song that was loaded, as known then (app.peakDb). */
  playPeak = $state.raw<{ id: number; db: number | null; multichannel?: boolean } | null>(null);
  private tried = new Set<string>(); // "id:render" of Atmos songs measured (or tried) this session
  private heard: boolean[] = []; // aligned with queue, for shuffle
  private history: number[] = []; // positions played, for prev in shuffle
  private token = 0; // bumped on every load, to drop stale async work
  private fails = 0;
  private failedToken = -1;
  private recoveries = 0; // a spatial stream that broke is reloaded at most twice
  private recoveredAt = 0;
  /** Only these objects or speakers of the Atmos song are heard (the Spatial audio view); gone with the next song. */
  solo = $state.raw<Solo | null>(null);
  private reloadAt: number | null = null; // where a stream that is still loading will start
  private switching: SpatialRender | null = null; // the render a pending user switch is loading
  private switchSeq = 0; // the newest user switch of the render wins
  private loadedId: number | null = null;
  private ownError = false;
  private measureBusy = false; // the background loop is running
  private gainFailed = new Set<number>(); // could not be measured this session: not tried again
  private peakTried = new Set<number>(); // asked for their peak this session
  private profileFailed = new Set<number>(); // the lab could not analyse these this session: not tried again
  private locked = new Set<number>(); // no access to read these for now: skipped by the background measure, not failed
  private resumeAt = 0; // a restored position (after a reload): the next load of that song starts there
  private deck: HTMLAudioElement | typeof helperAudio = engine.el; // who plays the song: the element, or the helper (bit-perfect)
  private wantsPlay = false; // the song is playing, or will once it is loaded
  private loadingToken = -1; // the token of the load that is on its way; one that was overtaken no longer counts
  private get loading() { return this.loadingToken === this.token; }
  private fallback: { id: number; reason: string } | null = null; // the helper could not play this one: the element does
  private fromSec = 0; // where playing last started or jumped to (Direct to DAC: the position heard never goes before it)

  /** After a reload: the saved queue, song and position, paused. Nothing loads until play is pressed. */
  restore(saved: { ids: number[]; index: number; timeSec: number; shuffle?: boolean; repeat?: "off" | "all" | "one"; loop?: { startSec: number; endSec: number } | null }, all: Track[]) {
    if (this.queue.length) return;
    if (typeof saved.shuffle === "boolean") this.shuffle = saved.shuffle;
    if (saved.repeat === "off" || saved.repeat === "all" || saved.repeat === "one") this.repeat = saved.repeat;
    if (saved.loop && loopOk(saved.loop)) this.loop = saved.loop;
    const byId = new Map(all.map((t) => [t.id, t]));
    const cur = saved.ids[saved.index];
    const q = saved.ids.map((id) => byId.get(id)).filter((t): t is Track => !!t);
    const i = q.findIndex((t) => t.id === cur);
    if (!q.length || i < 0) return;
    this.queue = q;
    this.heard = q.map(() => false);
    this.index = i;
    this.timeSec = Math.max(0, saved.timeSec || 0);
    this.durationSec = q[i]!.durationSec;
    this.resumeAt = this.timeSec;
    if (bit.on) void this.useDeck(q[i]!); // so that the player bar says at once who will play it
    this.syncMediaSession();
  }

  playTracks(tracks: Track[], startIndex = 0) {
    if (!tracks.length) return;
    startEngine(); // inside the user gesture
    this.queue = [...tracks];
    this.heard = tracks.map(() => false);
    this.history = [];
    this.fails = 0;
    directFlush();
    void this.load(Math.min(Math.max(0, startIndex), tracks.length - 1), true);
  }
  playNext(t: Track[]) { this.insert(this.index + 1, t); }
  addToQueue(t: Track[]) { this.insert(this.queue.length, t); }
  private insert(at: number, t: Track[]) {
    if (!t.length) return;
    const pos = Math.min(Math.max(0, at), this.queue.length);
    this.queue.splice(pos, 0, ...t);
    this.heard.splice(pos, 0, ...t.map(() => false));
    this.history = this.history.map((h) => (h >= pos ? h + t.length : h));
    if (this.index >= pos) this.index += t.length;
    if (this.index < 0) { this.index = 0; this.loadedId = null; this.syncMediaSession(); }
  }
  removeAt(i: number) {
    if (i < 0 || i >= this.queue.length) return;
    this.queue.splice(i, 1);
    this.heard.splice(i, 1);
    this.history = this.history.filter((h) => h !== i).map((h) => (h > i ? h - 1 : h));
    if (!this.queue.length) return this.clear();
    if (i < this.index) this.index--;
    else if (i === this.index) {
      const was = this.playing;
      const next = Math.min(i, this.queue.length - 1);
      this.index = next;
      void this.load(next, was);
    }
  }
  move(from: number, to: number) {
    const n = this.queue.length;
    if (from < 0 || from >= n || to < 0 || to >= n || from === to) return;
    const remap = (p: number) => {
      if (p === from) return to;
      if (from < to && p > from && p <= to) return p - 1;
      if (from > to && p >= to && p < from) return p + 1;
      return p;
    };
    const [t] = this.queue.splice(from, 1);
    this.queue.splice(to, 0, t);
    const [h] = this.heard.splice(from, 1);
    this.heard.splice(to, 0, h);
    this.history = this.history.map(remap);
    if (this.index >= 0) this.index = remap(this.index);
  }
  clear() {
    this.token++;
    directIdle();
    void engine.hold();
    this.deck.pause();
    this.deck.removeAttribute("src");
    this.deck.load();
    this.queue = []; this.heard = []; this.history = [];
    this.index = -1; this.playing = false; this.timeSec = 0; this.durationSec = 0;
    this.loadedId = null; this.loop = null; this.fails = 0; this.gaining = false;
    this.syncMediaSession();
  }
  jumpTo(i: number) {
    if (i < 0 || i >= this.queue.length) return;
    startEngine();
    this.fails = 0;
    directFlush();
    void this.load(i, true);
  }
  toggle() {
    if (!this.current) return;
    startEngine();
    if (this.playing) { void this.pause(); return; }
    if (this.loadedId !== this.current.id) { void this.load(this.index, true); return; }
    void this.resume();
  }
  next() { directFlush(); this.advance(false, false); }
  prev() {
    if (!this.current) return;
    if (this.timeSec > 3) return this.seek(0);
    let target: number | null = null;
    if (this.shuffle && this.history.length) target = this.history.pop()!;
    else if (this.index > 0) target = this.index - 1;
    else if (this.repeat === "all") target = this.queue.length - 1;
    if (target === null || target === this.index) return this.seek(0);
    startEngine();
    directFlush();
    void this.load(target, true);
  }
  seek(sec: number) {
    if (!this.current || !Number.isFinite(sec)) return;
    const dur = this.loadedId === this.current.id && Number.isFinite(this.deck.duration) ? this.deck.duration : this.current.durationSec;
    const t = Math.min(Math.max(0, sec), dur > 0 ? dur : sec);
    this.timeSec = this.fromSec = t;
    directFlush();
    if (this.loadedId !== this.current.id) { this.resumeAt = t; return; } // not loaded yet (after a reload, or still loading): it starts there
    if (this.reloadAt !== null) { this.reloadAt = t; return; } // its stream is loading again
    try { this.deck.currentTime = t; } catch {}
  }

  /** Pauses the queue and loops the test song. Call from a user gesture. */
  async startTest() {
    startEngine();
    if (directWanted() && !(await engageDirect())) return;
    if (this.playing) await this.pause();
    else await engine.hold();
    if (this.deck === helperAudio) await this.leaveHelper(); // the test song is made by the browser
    else engine.wake();
    this.testing = true;
    engine.applyDirect(app.audio); // still silent
    engine.playTest(testSong(engine.sampleRate));
    engine.release(app.audio);
  }
  async stopTest() {
    if (!this.testing) return;
    await engine.hold();
    engine.stopTest();
    this.testing = false;
    if (!this.playing) directIdle();
  }

  // ----- internals -----
  private nextIndex(auto: boolean, skipping: boolean): number | null {
    const n = this.queue.length;
    if (!n) return null;
    if (auto && !skipping && this.repeat === "one") return this.index;
    if (this.shuffle) {
      let cand = this.queue.map((_, i) => i).filter((i) => !this.heard[i] && i !== this.index);
      if (!cand.length) {
        if (this.repeat !== "all" && (auto || skipping)) return null;
        this.heard = this.queue.map((_, i) => i === this.index);
        cand = this.queue.map((_, i) => i).filter((i) => i !== this.index);
        if (!cand.length) return this.repeat === "all" ? this.index : null;
      }
      return cand[Math.floor(Math.random() * cand.length)];
    }
    if (this.index + 1 < n) return this.index + 1;
    return this.repeat === "all" ? 0 : null;
  }

  private advance(auto: boolean, skipping: boolean) {
    const i = this.nextIndex(auto, skipping);
    if (i === null) {
      if (auto || skipping) this.stopAtEnd();
      return;
    }
    if (this.shuffle && i !== this.index && this.index >= 0) this.history.push(this.index);
    startEngine();
    void this.load(i, true);
  }

  private stopAtEnd() {
    void this.pause(true);
    this.seek(0);
  }

  /** `ended`: the song is over, and what is still on its way to the DAC is heard. */
  private async pause(ended = false) {
    const was = this.playing;
    this.playing = this.wantsPlay = false;
    // Direct to DAC: the device goes quiet at once, and the song stays at what was heard, not at what was sent
    const back = !ended && was && direct.phase === "open" && this.deck === engine.el && direct.delaySec > 0 ? heardTime(engine.el.currentTime, direct.delaySec, true, this.fromSec) : null;
    directIdle(ended);
    await engine.hold();
    if (!this.playing) {
      this.deck.pause();
      if (back !== null && this.loadedId === this.current?.id && this.reloadAt === null) { try { this.deck.currentTime = back; } catch {} }
    }
    this.syncMediaSession();
  }

  /** Stops the player and resolves once it is silent. */
  quiet(): Promise<void> { return this.playing || this.wantsPlay ? this.pause() : engine.hold(); }

  private async resume() {
    if (!hasPlayer(currentPlace())) return; // a song that was still loading when the player went away
    this.wantsPlay = true;
    await this.stopTest();
    const token = this.token;
    if (directWanted() && this.deck === engine.el && !(await engageDirect())) {
      if (token === this.token) { this.playing = this.wantsPlay = false; this.syncMediaSession(); }
      return;
    }
    if (token !== this.token || !this.wantsPlay) return;
    // the guard: a bit-perfect song is at full level, so it does not follow quieter sound without being asked for
    if (this.deck === helperAudio && quieter) {
      this.playing = this.wantsPlay = false;
      bit.warn = true;
      this.syncMediaSession();
      return;
    }
    this.fromSec = this.deck.currentTime || this.timeSec;
    try {
      await this.deck.play();
    } catch (e) {
      if ((e as Error)?.name !== "AbortError" && token === this.token) this.fail(token, e);
      return;
    }
    if (token !== this.token) return;
    if (!hasPlayer(currentPlace())) return void this.pause();
    this.playing = true;
    if (this.deck === helperAudio) setQuieter(false);
    else engine.release(app.audio);
    this.syncMediaSession();
  }

  /** The person answered the guard: play at full level. */
  playFull() {
    setQuieter(false);
    this.toggle();
  }

  /** What the browser is about to sound (or sounds) with, for the guard of bit-perfect. */
  noteLevel() {
    if (this.deck === helperAudio) return;
    const v = app.systemReading, l = app.audio;
    // a system volume that cannot be read may be low: counted as quieter
    const systemDb = direct.shifted ? 0 : v.available ? (v.muted ? -100 : v.db - v.maxDb) : -1;
    if (quieterThanFull({ playerDb: l.playerVolumeDb, replayGainDb: l.replayGainDb, cutDb: Math.min(0, l.capCutDb) + Math.min(0, l.clipCutDb), systemDb, silent: l.silent })) setQuieter(true);
  }

  /** Off, Direct to DAC or bit-perfect (the setting in Advanced). The music pauses: what comes next is played by a click. */
  async chooseOutput(mode: OutputMode): Promise<void> {
    if (mode === outputMode()) return;
    if (mode === "direct") startEngine(); // within the click
    await this.quiet();
    await this.stopTest();
    if (bit.direct) await leaveDirect();
    setOutputMode(mode);
    if (directWanted()) { startEngine(); await engageDirect(); }
  }

  /** Keeps a measured gain on a song that has none, here and in the library list. Never changes a gain that is there (an Atmos song's gain of another render is replaced). */
  private setGain(t: Track, g: GainResult) {
    if (g.trackGainDb === null) return;
    const lib = app.tracks.find((x) => x.id === t.id);
    for (const x of [t, lib]) {
      if (!x) continue;
      if (typeof g.peakDb === "number") x.peakDb = g.peakDb;
      if (x.spatial && g.spatialRender) Object.assign(x, { trackGainDb: g.trackGainDb, loudnessLufs: g.loudnessLufs, spatialRender: g.spatialRender });
      else if (x.trackGainDb === null) { x.trackGainDb = g.trackGainDb; x.loudnessLufs = g.loudnessLufs; }
    }
  }

  /** A song with a gain but no known peak (measured before peaks were kept) gets one while it is loaded, in the background. */
  private wantPeak(t: Track) {
    if (typeof t.peakDb === "number" || t.trackGainDb === null || this.peakTried.has(t.id)) return;
    this.peakTried.add(t.id);
    void backend.trackPeak(t.id).then((db) => {
      if (db === null) return;
      for (const x of [t, app.tracks.find((x) => x.id === t.id)]) if (x) x.peakDb = db;
    }, (e) => { if (noAccess(e) || (e as Error)?.name === "Dropped") this.peakTried.delete(t.id); });
  }

  /** The song still has to be measured: it has no gain, or (an Atmos song in the web version) none for the render that plays now. Not tried yet this session. */
  private wantsGain(t: Track): boolean {
    if (t.spatial) { const r = targetRender(); return needsSpatialGain(t, r) && !this.tried.has(`${t.id}:${r}`); }
    return t.trackGainDb === null && !this.gainFailed.has(t.id);
  }

  /** The next song in the queue that has no gain and was not tried yet: the ones after this song first, then the earlier ones. The song at hand is left out (load measures it). */
  private nextToMeasure(): Track | undefined {
    const at = this.index;
    const order = [...this.queue.slice(at + 1), ...this.queue.slice(0, Math.max(0, at))];
    return order.find((t) => this.wantsGain(t) && !this.locked.has(t.id) && t.id !== this.current?.id);
  }

  /** An Atmos song is measured in the background (it is decoded whole) and never waited for. Its gain applies from its next play. */
  private measureSpatial(t: Track): Promise<void> {
    if (!this.wantsGain(t)) return Promise.resolve();
    const key = `${t.id}:${targetRender()}`;
    this.tried.add(key);
    return backend.trackGain(t.id).then((got) => this.setGain(t, got), (e) => {
      if (noAccess(e)) this.locked.add(t.id);
      if (noAccess(e) || (e as Error)?.name === "Dropped") this.tried.delete(key);
    });
  }

  /** Measures the queue's songs without a gain in the background, one at a time. Run again when the queue or the song changes; it picks the next song from the queue as it is then. */
  async measureQueue() {
    if (this.current?.spatial) { void this.measureSpatial(this.current); backend.measureFirst(this.current.id); } // the song that plays (also after a change of the setting)
    if (this.measureBusy) return;
    this.measureBusy = true;
    this.locked.clear();
    try {
      for (let t = this.nextToMeasure(); t; t = this.nextToMeasure()) {
        if (t.spatial) { await this.measureSpatial(t); continue; }
        let locked = false;
        const got = await backend.trackGain(t.id).catch((e) => { locked = noAccess(e); return null; });
        if (locked) { this.locked.add(t.id); continue; }
        if (!got || got.trackGainDb === null) { this.gainFailed.add(t.id); continue; }
        // by id: the queue may have moved. The song that is playing keeps the gain it has.
        if (t.id === this.current?.id) continue;
        for (const q of this.queue) if (q.id === t.id) this.setGain(q, got);
        this.setGain(t, got);
      }
    } finally { this.measureBusy = false; }
  }

  /** Loudness lab: fetches the profile of a song (the backend caches it), and starts on the next one. Only while the lab is on. */
  async wantProfile(t: Track | null = this.current) {
    const mode = activeLab(app.settings)?.mode ?? "off";
    if (!t || mode === "off" || this.profileFailed.has(t.id)) return;
    if (this.labProfile?.id !== t.id) {
      try {
        const profile = await backend.loudnessProfile(t.id);
        if (this.current?.id === t.id) this.labProfile = { id: t.id, profile };
      } catch (e) { if ((e as Error)?.name !== "Dropped" && !noAccess(e)) this.profileFailed.add(t.id); }
    }
    const next = this.queue[this.index + 1];
    if (next && t.id === this.current?.id && !this.profileFailed.has(next.id)) void backend.loudnessProfile(next.id).catch((e) => { if ((e as Error)?.name !== "Dropped" && !noAccess(e)) this.profileFailed.add(next.id); });
  }

  private async load(i: number, autoplay: boolean) {
    const t = this.queue[i];
    if (!t) return;
    const token = ++this.token;
    this.playing = false;
    this.wantsPlay = autoplay;
    this.loadingToken = token;
    await this.stopTest();
    if (engine.ready) await engine.hold(); // the old song is silent before anything changes
    if (token !== this.token) return;
    this.deck.pause();
    await this.useDeck(t);
    if (token !== this.token) return;
    const helper = this.helperFor(t);
    let at = i === this.index && this.resumeAt > 0 ? this.resumeAt : 0;
    this.resumeAt = 0;
    this.index = i;
    this.heard[i] = true;
    this.loadedId = null;
    this.timeSec = at;
    this.durationSec = t.durationSec;
    this.failedToken = -1;
    this.fromSec = at;
    this.recoveries = 0;
    this.switching = null;
    this.solo = null;
    this.reloadAt = null;
    let render: SpatialRender | undefined;
    this.spatialPlay = null;
    this.playPeak = null;
    // Access first, while the click still counts (the prompt needs one): measuring cannot ask, and without it would guess the gain
    try { await backend.askAccess(t.id); }
    catch (e) { if (token === this.token) { this.gaining = false; this.fail(token, e, (e as Error).message); } return; }
    if (token !== this.token) return;
    this.locked.clear();
    void this.measureQueue(); // the songs ahead could not be read before
    if (t.spatial) {
      // An Atmos song never waits for its measure: it plays at once with the gain it has for this render, or a provisional one
      render = targetRender();
      this.spatialPlay = { id: t.id, render, gainDb: spatialGain(t, render).gainDb };
      void this.measureSpatial(t);
    } else if (t.trackGainDb === null && !helper) { // (the helper applies no gain)
      // no gain yet: nothing is loaded until the server has measured the song (a failure plays it with the fallback gain)
      this.deck.removeAttribute("src");
      this.deck.load();
      this.loadedId = null;
      this.syncMediaSession();
      this.gaining = true;
      backend.measureFirst(t.id); // before the songs measured ahead
      let locked = false;
      const got = await backend.trackGain(t.id).catch((e) => { locked = noAccess(e); return null; });
      if (token !== this.token) return; // a newer load wins and owns the flag
      this.gaining = false;
      if (got) this.setGain(t, got); else if (!locked) this.gainFailed.add(t.id);
    }
    let src: string;
    try { src = await backend.audioSrc(t.id, render); }
    catch (e) { if (token === this.token) this.fail(token, e, (e as Error).message); return; }
    if (token !== this.token) return;
    // more than two channels are mixed down here; an Atmos song is rendered to two already
    const multichannel = !t.spatial && ((await backend.channels(t.id).catch(() => undefined)) ?? 0) > 2;
    if (token !== this.token) return;
    // An Atmos song in a binaural render is already for headphones: the BRIR convolution is skipped for it. The stream says which render it is.
    let binaural = false;
    if (t.spatial) {
      try { binaural = ((await renderOf(src, t.title)) ?? t.spatialRender ?? "stereo") !== "stereo"; }
      catch (e) { if (token === this.token) this.fail(token, e, (e as Error).message); return; }
      if (token !== this.token) return;
    }
    engine.setBrirBypass(this.forHeadphones = binaural);
    lab.off(); // silent here
    if (activeLab(app.settings) && t.spatial) void this.wantProfile(t); // it takes a while for an Atmos song: the lab joins in when it is there
    else if (activeLab(app.settings) && !helper) { // loudness lab on: the song's profile before it plays (cached after the first time)
      this.gaining = true;
      await this.wantProfile(t);
      if (token !== this.token) return;
      this.gaining = false;
    }
    if (this.resumeAt > 0) { at = this.resumeAt; this.resumeAt = 0; } // moved while it was loading
    const from = at;
    this.loadedId = t.id;
    this.playPeak = { id: t.id, db: loadPeakDb(t, render ?? null), multichannel };
    this.loadingToken = -1;
    const deck = this.deck;
    deck.src = src;
    deck.load();
    if (at > 0) {
      if (helper) deck.currentTime = from; // it is given the start with the song
      else deck.addEventListener("loadedmetadata", () => { if (token === this.token) this.seek(from); }, { once: true });
    }
    // the new song's ReplayGain and clip cut are set while the output is still silent
    if (engine.ready) { engine.applyDirect(app.audio); labTick(true); }
    this.syncMediaSession();
    this.wantPeak(t);
    if (!autoplay) return;
    await this.resume();
  }

  private fail(token: number, e?: unknown, message?: string) {
    if (token !== this.token || this.failedToken === token) return;
    this.failedToken = token;
    this.loadingToken = -1;
    const t = this.current;
    if (e && (e as Error).name === "NotAllowedError") {
      app.error = "The browser blocked playback. Press play again.";
      this.ownError = true;
      this.playing = false;
      return;
    }
    if (e && (e as Error).name === "NoAccess") { // the next songs would fail the same way: stay here for another try
      app.error = message ?? (e as Error).message;
      this.ownError = true;
      this.playing = false;
      return;
    }
    app.error = message ?? (t ? `Cannot play "${t.title}"` : "Cannot play this file");
    this.ownError = true;
    this.fails++;
    this.playing = false;
    if (this.fails >= this.queue.length) { this.stopAtEnd(); return; }
    this.advance(true, true);
  }

  /**
   * A spatial stream can break (the web version's service worker was stopped mid-stream, and the next seek fails): the source is loaded
   * again, back at the same position and playing if it was. Twice at most, then the error is shown as for any song. True if it started.
   */
  private recover(): boolean {
    const t = this.current;
    if (!t?.spatial || t.id !== this.loadedId) return false;
    const now = Date.now();
    if (now - this.recoveredAt > 30_000) this.recoveries = 0; // it played on for a while since the last one
    if (this.recoveries >= 2) return false;
    this.recoveries++;
    this.recoveredAt = now;
    const token = this.token;
    void this.reloadStream(t, this.spatialPlay?.id === t.id ? this.spatialPlay.render : undefined, token).catch((e) => this.fail(token, e, (e as Error).message));
    return true;
  }

  /**
   * Loads a spatial song's stream again (in `render`), back at the position it had and playing if it was. `before` gets the new source
   * first and can stop the reload by returning false. Both the recovery and the user's render switch use it. Stale work (a newer load) is dropped.
   */
  private async reloadStream(t: Track, render: SpatialRender | undefined, token: number, before?: (src: string) => Promise<boolean>): Promise<void> {
    const el = engine.el;
    const src = await backend.audioSrc(t.id, render, this.solo); // (the web version hands the file to the worker again)
    if (token !== this.token) return;
    if (before && !(await before(src))) return;
    if (token !== this.token) return;
    const at = this.reloadAt ?? (Number.isFinite(el.currentTime) ? el.currentTime : this.timeSec), resume = this.playing;
    this.reloadAt = at;
    el.src = src;
    el.load();
    el.addEventListener("loadedmetadata", () => {
      if (token !== this.token) return;
      el.currentTime = this.reloadAt ?? at;
      this.reloadAt = null;
      if (resume) void el.play().catch(() => {});
    }, { once: true });
  }

  /** Hears only some objects or speakers of the Atmos song that plays, or (null) all of it again. */
  isolate(solo: Solo | null) {
    const t = this.current, sp = this.spatialPlay;
    if (solo && !solo.objects && !solo.speakers) solo = null;
    if (!t?.spatial || !sp || sp.id !== t.id || t.id !== this.loadedId || (!solo && !this.solo)) return;
    this.solo = solo;
    const token = this.token;
    // (a switch of the head that is on its way reads `solo` when it loads)
    void this.reloadStream(t, this.switching ?? sp.render, token, async () => this.solo === solo).catch((e) => { if (token === this.token) this.fail(token, e, (e as Error).message); });
  }

  /** Turning the head starts or stops (a click): the Atmos song that plays is loaded again, as its virtual speakers or as two ears. */
  turnHead(on: boolean) {
    headUi.on = on;
    headUi.error = "";
    if (on) startEngine(); // the click lets the audio chain be made, also before anything played
    const t = this.current, sp = this.spatialPlay;
    if (!t?.spatial || !sp || sp.id !== t.id || t.id !== this.loadedId) return;
    const token = this.token;
    void this.reloadStream(t, this.switching ?? sp.render, token, async () => headUi.on === on).catch((e) => { if (token === this.token) this.fail(token, e, (e as Error).message); });
  }

  /**
   * The user changed the Spatial audio setting: the Atmos song that plays (or is paused) is loaded again in the render that now plays,
   * at the same position and in the same play state, with the gain for that render. Not an error recovery. The one case where a gain
   * changes while its song plays.
   */
  switchSpatial() {
    const t = this.current, sp = this.spatialPlay;
    if (!t?.spatial || !sp || sp.id !== t.id || t.id !== this.loadedId) return;
    const render = targetRender();
    if (!needsRenderSwitch(this.switching ?? sp.render, render)) return; // (a switch still on its way counts as the render that plays)
    const token = this.token, seq = ++this.switchSeq;
    if (!needsRenderSwitch(sp.render, render)) { this.switching = null; return; } // back to the render that plays: the pending switch is dropped
    this.switching = render;
    void this.reloadStream(t, render, token, async (src) => {
      let binaural: boolean;
      try { binaural = ((await renderOf(src, t.title)) ?? "stereo") !== "stereo"; }
      catch (e) { if (token === this.token && seq === this.switchSeq) { this.switching = null; this.fail(token, e, (e as Error).message); } return false; }
      if (token !== this.token || seq !== this.switchSeq) return false;
      engine.setBrirBypass(this.forHeadphones = binaural);
      this.spatialPlay = { id: t.id, render, gainDb: spatialGain(t, render).gainDb }; // (the engine follows through spatialTrack)
      this.playPeak = { id: t.id, db: loadPeakDb(t, render) };
      this.switching = null;
      void this.measureSpatial(t);
      return true;
    }).catch((e) => { if (token === this.token && seq === this.switchSeq) this.switching = null; if (token === this.token && seq === this.switchSeq) this.fail(token, e, (e as Error).message); });
  }

  /** The player came or went with the place (shared/mode.ts): without it nothing of the queue plays, and the media keys are not ours. */
  placeChanged(there: boolean) {
    // Direct to DAC is the player's: elsewhere the browser plays as before, with the volume given back
    if (!there) void leaveDirect();
    else if (directWanted() && settingsLoaded) restoreDirect();
    if (!there && this.deck === helperAudio) { this.playing = this.wantsPlay = false; void this.leaveHelper(); this.syncMediaSession(); }
    else if (!there && this.playing) void this.pause();
    else this.syncMediaSession();
  }

  syncMediaSession() {
    if (!("mediaSession" in navigator)) return;
    const t = hasPlayer(currentPlace()) ? this.current : null;
    navigator.mediaSession.playbackState = t ? (this.playing ? "playing" : "paused") : "none";
    if (!t) { navigator.mediaSession.metadata = null; return; }
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.title, artist: t.artist, album: t.album,
        artwork: t.hasArt && backend.artUrl(t.id, 512) ? [{ src: new URL(backend.artUrl(t.id, 512), location.href).href }] : [],
      });
    } catch {}
  }

  /** Wires element events, the time poll and the media keys. Called once by init(). */
  attach() {
    engine.el.addEventListener("error", () => {
      if (this.deck !== engine.el || !engine.el.getAttribute("src")) return;
      if (this.recover()) return;
      this.fail(this.token);
    });
    helperAudio.addEventListener("error", () => this.helperFailed());
    helperAudio.addEventListener("taken", () => {
      if (this.deck !== helperAudio) return;
      this.playing = this.wantsPlay = false;
      this.resumeAt = this.timeSec;
      this.loadedId = null;
      this.syncMediaSession();
    });
    for (const deck of [engine.el, helperAudio]) {
      deck.addEventListener("playing", () => {
        if (deck !== this.deck) return;
        this.fails = 0;
        if (this.ownError) { this.ownError = false; app.error = null; }
      });
      deck.addEventListener("loadedmetadata", () => {
        if (deck === this.deck && Number.isFinite(deck.duration) && deck.duration > 0) this.durationSec = deck.duration;
      });
      deck.addEventListener("ended", () => { if (deck === this.deck && this.playing) this.advanceOrRepeat(); });
    }
    setInterval(() => {
      if (!this.current || this.loadedId !== this.current.id) return; // not loaded: the element says nothing about this song
      if (this.reloadAt !== null) return; // nor while its stream is loaded again
      const el = this.deck, sent = el.currentTime;
      if (this.loop && loopOk(this.loop) && this.playing && sent >= this.loop.endSec) {
        el.currentTime = this.loop.startSec;
        this.timeSec = this.fromSec = this.loop.startSec;
        return;
      }
      const t = el === engine.el ? heardTime(sent, direct.delaySec, this.playing, this.fromSec) : sent;
      if (Math.abs(t - this.timeSec) > 0.04) this.timeSec = t;
    }, 50);
    const ms = "mediaSession" in navigator ? navigator.mediaSession : null;
    if (ms) {
      const set = (a: MediaSessionAction, f: MediaSessionActionHandler) => { try { ms.setActionHandler(a, (d) => { if (hasPlayer(currentPlace())) f(d); }); } catch {} };
      set("play", () => { if (!this.playing) this.toggle(); });
      set("pause", () => { if (this.playing) this.toggle(); });
      set("previoustrack", () => this.prev());
      set("nexttrack", () => this.next());
      set("seekto", (d) => { if (d.seekTime != null) this.seek(d.seekTime); });
    }
  }

  private advanceOrRepeat() {
    if (this.repeat === "one") {
      this.fromSec = 0;
      this.deck.currentTime = 0;
      void this.deck.play().catch(() => {});
      return;
    }
    this.advance(true, false);
  }

  // ----- bit-perfect: the helper plays the song in place of the element (output.svelte.ts) -----

  /** The position of the song that is loaded, as its player says it. */
  get elementTime() { return this.deck.currentTime; }

  /** The current song is played by the helper, or will be. */
  get viaHelper(): boolean { return !!this.current && this.helperFor(this.current); }

  private helperFor(t: Track): boolean {
    return bit.on && !bit.borrowed && !mobile && !t.spatial && this.fallback?.id !== t.id;
  }

  /** Picks who plays `t`. The one left behind is emptied: the helper then gives the device back, which the browser may need. */
  private async useDeck(t: Track): Promise<void> {
    const next = this.helperFor(t) ? helperAudio : engine.el;
    if (next !== this.deck) {
      this.deck.removeAttribute("src");
      this.deck.load();
      this.deck = next;
    }
    bit.using = next === helperAudio;
    bit.note = !bit.on || bit.using ? null : t.spatial ? "Atmos songs play through the browser" : bit.borrowed ? "Paused while a sound tool is open" : this.fallback?.id === t.id ? this.fallback.reason : null;
    if (bit.using) return engine.sleep();
    await helperAudio.settled();
    engine.wake();
  }

  private async leaveHelper(): Promise<void> {
    this.token++;
    this.resumeAt = this.timeSec;
    this.loadedId = null;
    this.deck.removeAttribute("src");
    this.deck.load();
    this.deck = engine.el;
    bit.using = false;
    await helperAudio.settled();
    engine.wake();
  }

  /**
   * The setting, the device or a borrowing tool changed: the song moves. Into the helper it waits paused: there it plays at full
   * scale, so it must not start by itself. Back into the browser it goes on as it was.
   */
  switchOutput(deviceChanged = false) {
    const t = this.current;
    if (bit.on && !bit.borrowed) this.fallback = null;
    if (!t || this.testing) return;
    const helper = this.helperFor(t), there = this.deck === helperAudio;
    if (helper === there && !(helper && deviceChanged)) return;
    if (this.loadedId !== t.id && !this.loading) { void this.useDeck(t); return; }
    this.resumeAt = this.timeSec;
    void this.load(this.index, !helper && this.wantsPlay);
  }

  /** The test song is over: a song that is not loaded says at once who will play it. */
  afterTest() {
    if (this.current && !this.loading && this.loadedId !== this.current.id) void this.useDeck(this.current);
  }

  /** A song or format the helper cannot play goes through the browser, and says why. A device that fails stops: it is not skipped past. */
  private helperFailed() {
    const t = this.current, e = helperAudio.error;
    if (this.deck !== helperAudio || !t || !e) return;
    this.resumeAt = this.timeSec;
    if (e.code === "unsupported-song" || e.code === "unsupported-format" || e.code === "helper") {
      this.fallback = { id: t.id, reason: e.message };
      void this.load(this.index, this.wantsPlay);
      return;
    }
    this.playing = this.wantsPlay = false;
    this.loadedId = null;
    app.error = e.message;
    this.ownError = true;
    this.syncMediaSession();
  }
}

export const player = new Player();

let started = false;
/** Loads everything, opens the socket, wires the audio chain. Never starts playback. */
export async function init(): Promise<void> {
  if (started) return;
  started = true;
  // The effects below have to outlive the page that called this (the player goes away with the place). Called straight from a
  // component they would hang on it, and one that is waiting to run while it is destroyed never runs again.
  await null;

  player.attach();
  directHost({
    engine,
    pause: () => player.quiet(),
    say: (message) => { app.error = message; },
    async systemVolume() {
      // the helper says it on connect: a moment may pass
      for (let i = 0; i < 20 && !app.systemReading.available && direct.phase !== "lost"; i++) /* (lost: likely the helper itself) */ await new Promise((r) => setTimeout(r, 100));
      return app.systemReading.available ? app.systemReading : null;
    },
    volume: () => app.settings.playerVolumeDb,
    setVolume(db) {
      app.settings.playerVolumeDb = db;
      engine.applyDirect(app.audio); // silent here
    },
  });
  engine.onRelease = () => { player.noteLevel(); directPlay(); };
  backend.onMeasuring((id, part) => { if (part === null) delete player.measured[id]; else player.measured[id] = part; });

  $effect.root(() => {
    $effect(() => {
      const there = hasPlayer(currentPlace());
      untrack(() => player.placeChanged(there));
    });
    // bit-perfect on, off, borrowed by a tool, or another device: the song moves
    let device = bit.device;
    $effect(() => {
      bit.on; bit.borrowed;
      const changed = bit.device !== device;
      device = bit.device;
      untrack(() => {
        if (changed && bit.direct) void player.quiet().then(() => directDrop()); // the next play opens the new device
        player.switchOutput(changed);
      });
    });
    $effect(() => { if (!player.testing) untrack(() => player.afterTest()); });
    // audio follows app.live and nothing else
    $effect(() => {
      const live = app.audio;
      untrackedUpdate(live);
      untrack(() => { if (player.playing) player.noteLevel(); });
    });
    $effect(() => {
      const db = app.settings.playerVolumeDb;
      if (direct.shifted) untrack(() => directVolume(db));
    });
    // Direct to DAC: however the music stopped (an error, say), the device is not kept on silence
    $effect(() => {
      if (direct.phase !== "open" || player.playing || player.testing) return;
      const t = setTimeout(() => directIdle(), 2000);
      return () => clearTimeout(t);
    });
    $effect(() => engine.setBrirHeld(original.held));
    $effect(() => headPeakDb(app.peakDb));
    // songs in the queue without a gain are measured in the background
    $effect(() => {
      player.queue.map((t) => t.id);
      player.index;
      untrack(() => void player.measureQueue());
    });
    // how Atmos songs play (the setting, or a head model that arrived): the songs of the queue are measured for the render that plays
    onSpatialChange(() => { spatialTick++; });
    void loadHeads(app.settings);
    onSpatialPick(() => player.switchSpatial());
    $effect(() => {
      const mode = app.settings.spatialMode;
      const hasSpatial = app.tracks.some((t) => t.spatial);
      spatialTick;
      untrack(() => { setSpatialMode(mode); spatialUi.render = targetRender(); void player.measureQueue(); void ensureDefaultHead(app.settings, hasSpatial); });
    });
    // loudness lab: the profile of the song at hand, when the lab is switched on
    $effect(() => {
      activeLab(app.settings)?.mode;
      player.current?.id;
      untrack(() => void player.wantProfile());
    });
    // the built-in profile is never edited: an edit of it moves to a new profile (before the save below, so the file never holds the edit in it)
    $effect(() => {
      const s = app.settings;
      s.profileId; JSON.stringify([s.groups, s.fixedFilters]); // watched, deep
      if (!settingsLoaded) return;
      untrack(() => { const id = "p" + Date.now().toString(36); if (forkBuiltin(s, id)) app.forked = id; });
    });
    // web: the gear is exact only while the system volume is read (see syncGear)
    $effect(() => {
      const s = app.settings;
      s.profileId; s.gear.estimated; usesSystemVolume(); // watched
      if (!settingsLoaded) return;
      untrack(() => syncGear());
    });
    // web: the Chrome extension gets the settings and the mode too (it does nothing without an extension id, shared/extension.ts)
    $effect(() => {
      const json = JSON.stringify(app.settings), mode = currentMode();
      if (!settingsLoaded) return;
      untrack(() => pushSettingsToExtension(JSON.parse(json), mode));
    });
    // all system sound: the helper gets the table again (debounced) when the settings change
    $effect(() => {
      const json = JSON.stringify(app.settings);
      if (!settingsLoaded) return;
      untrack(() => settingsChangedForGlobal(() => JSON.parse(json)));
    });
    // debounced settings save
    $effect(() => {
      const json = JSON.stringify(app.settings);
      if (!settingsLoaded || json === lastSaved) return;
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(() => { saveTimer = null; void saveNow(); }, 300);
    });
  });

  setInterval(() => labTick(), 100);
  addEventListener("pagehide", flushSettings);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushSettings(); });

  backend.listen(onMessage, onReconnect);

  while (!(await loadSettings())) await new Promise((r) => setTimeout(r, 2000));
  if (directWanted()) restoreDirect();
  else if (!bit.direct) forgetDirect();
  await Promise.allSettled([refreshLibrary(), refreshCurves()]);
  void import("./brir.svelte").then((b) => b.loadBrir()).catch(() => {}).then(() => import("./convolution.svelte")).then((c) => c.startConvolution()).catch(() => {}); // convolution is optional; no file or no server answer leaves it off
  restorePlayback();
  startGlobal(() => app.settings);
  startExtensionWatch();
  void import("./lastfm.svelte").then((m) => m.startLastfm());
  app.ready = true;
  if (app.error?.startsWith("Could not load")) app.error = null;
}

// The queue, song, position, shuffle, repeat and loop survive a reload of the page (they come back paused). Kept in this browser only.
const PLAYBACK_KEY = "dreepy.playback";
function restorePlayback() {
  try {
    const saved = JSON.parse(localStorage.getItem(PLAYBACK_KEY) ?? "null");
    if (saved && Array.isArray(saved.ids)) player.restore(saved, app.tracks);
  } catch {}
  const save = () => {
    if (player.testing) return;
    try { localStorage.setItem(PLAYBACK_KEY, JSON.stringify({ ids: player.queue.map((t) => t.id), index: player.index, timeSec: Math.round(player.timeSec * 10) / 10, shuffle: player.shuffle, repeat: player.repeat, loop: player.loop })); } catch {}
  };
  setInterval(save, 2000);
  addEventListener("pagehide", save);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") save(); });
}

/** Loudness lab: the plan at the playback position, about ten times a second. Does nothing while the lab is off. */
function labTick(direct = false) {
  const p = player.labProfile, cur = player.current;
  lab.tick({
    lab: app.globalNeutral ? undefined : activeLab(app.settings), // global mode: the lab's stage goes back to unity
    profile: p && cur && p.id === cur.id && !player.testing ? p.profile : null,
    timeSec: player.elementTime,
    levelDb: app.live.levelDb,
    flatDb: flatAt(app.settings),
    flat: original.held,
  }, direct);
}

function untrackedUpdate(live: MathResult) {
  if (engine.ready) {
    engine.update(live);
  }
}
