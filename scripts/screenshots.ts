// `bun scripts/screenshots.ts [outDir] [scene...]` (default docs/screenshots, the scenes the docs use; webp files) writes screenshots of the web version
// (dist/pwa: `bun run build:pwa`; the popups need `bun run build:extension`). `--check` runs behaviour checks instead (prints pass/fail).
// No dependencies: an in-process server for dist/pwa, an installed Edge or Chrome (headless, own temp profile, killed at the end,
// BROWSER=<path> picks another) driven over the DevTools protocol. The page gets a fake helper and a fake extension (nothing reaches
// 127.0.0.1:4478), and an invented demo library; no real artists or songs.
import { DEFAULT_LOUDNESS_LAB } from "../shared/loudness/config";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_SETTINGS, DEFAULT_GROUPS } from "../shared/defaults";
import { KNOWN_GEAR } from "../shared/test-settings";
import type { EarResult, Settings } from "../shared/types";

const ROOT = join(import.meta.dir, "..");
const W = 1280, H = 800, SCALE = 2, POPUP_W = 336;

// ---------- what the fake extension and helper are like ----------
interface Sc {
  ext: boolean; helper: boolean; vol: number; muted: boolean; volOk: boolean; // system volume 0..1
  global: Record<string, unknown>; webDb: number; live: boolean; tabs: number; oldExt: boolean;
  output?: "files" | "novolume" | "live"; // the helper's output: song files only, live sound too, and keeping the system volume (none: a helper from before)
}
const SC: Sc = { ext: false, helper: false, vol: 0.25, muted: false, volOk: true, global: {}, webDb: -8, live: true, tabs: 1, oldExt: false };
const READY: Partial<Sc> = { ext: true, helper: true, global: { supported: true } };

/** Runs in the page before any page script (written as a function, sent as text: it uses nothing from this file). */
function fakes(sc: Sc) {
  const w = window as any;
  w.__calls = [] as { via: string; method: string; path: string; body?: unknown }[];
  w.__ext = [] as unknown[];
  const copy = <T,>(x: T): T => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
  const dbOf = (s: number) => (s <= 0.001 ? -60 : Math.max(-60, 40 * Math.log10(s)));
  const vol = { available: sc.volOk, db: dbOf(sc.vol), scalar: sc.vol, muted: sc.muted, minDb: -60, maxDb: 0 };
  const g: any = { supported: true, backend: "equalizerapo", enabled: false, loudness: true, eq: true, active: false, problem: null, lufs: null, correctionDb: 0, gainDb: 0, peakDb: null, ...sc.global };
  const ext: any = { ok: true, version: "0.5.0", liveCorrection: sc.live, tabs: sc.tabs };
  if (!sc.oldExt) ext.webVolumeDb = sc.webDb;
  const listeners = new Set<(m: unknown) => void>();
  const tell = (m: unknown) => listeners.forEach((f) => f(copy(m)));
  w.__state = { vol, g, ext };

  const handle = (via: string, method: string, path: string, body: any): { http: number; data?: unknown } => {
    if (!sc.helper) return { http: 0 };
    w.__calls.push({ via, method, path, body: copy(body) });
    if (path === "/api/global" && method === "GET") return { http: 200, data: g };
    if (path === "/api/global" && method === "PUT") {
      for (const k of ["enabled", "loudness", "eq"]) if (typeof body?.[k] === "boolean") g[k] = body[k];
      if (!g.loudness) g.eq = true;
      g.active = g.enabled && g.supported && !g.problem;
      tell({ type: "global", status: g });
      return { http: 200, data: g };
    }
    if (path === "/api/global/output") return { http: 200, data: !g.enabled ? { backend: g.backend, on: false, secondsAgo: null, pregain: null, filters: [], convolution: null, texts: [] } : {
      backend: g.backend, on: true, secondsAgo: 3, pregain: { gainDb: -9.87, correctionDb: -2.1, tableDb: -1.5, songPeakDb: 0, boostPeakDb: 9.87, convPeakDb: 0 }, convolution: null,
      filters: [{ type: "lsq", freq: 105, q: 0.7, gainDb: 8.4 }, { type: "pk", freq: 3000, q: 1.2, gainDb: -1.5 }, { type: "hsq", freq: 9000, q: 0.7, gainDb: 3.15 }],
      texts: [
        { name: "dreepy.txt", where: "C:\\Program Files\\EqualizerAPO\\config\\dreepy.txt", text: "Stage: post-mix\r\nPreamp: -9.87 dB\r\nFilter 1: ON LSC Fc 105 Hz Gain 8.4 dB Q 0.7\r\nFilter 2: ON PK Fc 3000 Hz Gain -1.5 dB Q 1.2\r\nFilter 3: ON HSC Fc 9000 Hz Gain 3.15 dB Q 0.7\r\nStage: post-mix capture\r\n" },
        { name: "config.txt", where: "C:\\Program Files\\EqualizerAPO\\config\\config.txt", text: "Include: dreepy.txt\r\nPreamp: -6 dB\r\nInclude: example.txt\r\n" },
      ] } };
    if (path === "/api/global/table") return { http: 200, data: g };
    if (path === "/api/output/song" && sc.output) return { http: 200, data: { ok: true } };
    if (path === "/api/output" && sc.output) return { http: 200, data: method === "PUT" ? { ok: true } : { supported: true, problem: null, device: null, devices: [{ id: "d1", name: "USB DAC" }], ...(sc.output !== "files" ? { live: true } : {}), ...(sc.output === "live" ? { liveVolume: true } : {}) } };
    if (path === "/api/system-volume") {
      if (typeof body?.scalar === "number") { vol.scalar = body.scalar; vol.db = dbOf(body.scalar); }
      else if (typeof body?.db === "number") { vol.db = body.db; vol.scalar = Math.pow(10, body.db / 40); }
      tell({ type: "windowsVolume", volume: vol });
      return { http: 200, data: { ok: true } };
    }
    if (path === "/api/status") return { http: 200, data: { version: "1.1.0", autostart: true } };
    if (path === "/api/autostart") return { http: 200, data: { ok: true } };
    return { http: 404 };
  };
  const helperUrl = (u: unknown) => /127\.0\.0\.1(:4478|-helper)/.test(String(u));

  // a socket to the helper: opens at once when there is a helper, else it fails
  const Real = w.WebSocket;
  w.WebSocket = function (url: string, ...rest: unknown[]) {
    if (!helperUrl(url)) return new Real(url, ...rest);
    const s: any = { readyState: 0, close() { s.readyState = 3; listeners.delete(l); setTimeout(() => s.onclose?.({}), 0); }, send() {}, addEventListener() {}, removeEventListener() {} };
    const l = (m: unknown) => s.onmessage?.({ data: JSON.stringify(m) });
    setTimeout(() => {
      if (!sc.helper) { s.readyState = 3; s.onerror?.({}); s.onclose?.({}); return; }
      s.readyState = 1; s.onopen?.({}); listeners.add(l);
      l({ type: "windowsVolume", volume: vol }); l({ type: "global", status: g });
    }, 30);
    return s;
  };
  Object.assign(w.WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
  const realFetch = w.fetch.bind(w);
  w.fetch = (input: any, init: any = {}) => {
    const url = typeof input === "string" ? input : input?.url ?? String(input);
    if (!helperUrl(url)) return realFetch(input, init);
    const r = handle("direct", init.method ?? "GET", new URL(url).pathname, init.body ? JSON.parse(init.body) : undefined);
    return r.http ? Promise.resolve(new Response(JSON.stringify(r.data ?? null), { status: r.http, headers: { "content-type": "application/json" } })) : Promise.reject(new TypeError("Failed to fetch"));
  };

  // the extension, for the page (chrome.runtime.sendMessage / connect)
  if (!sc.ext) return;
  const reply = (msg: any) => {
    if (msg.type === "settings") { w.__ext.push(msg); return { ok: true }; }
    if (msg.type === "live") ext.liveCorrection = !!msg.on;
    if (msg.type === "webVolume" && !sc.oldExt) ext.webVolumeDb = msg.db;
    return copy(ext);
  };
  w.chrome = {
    runtime: {
      lastError: undefined,
      sendMessage(_id: string, msg: unknown, cb?: (r: unknown) => void) { const r = reply(msg); setTimeout(() => cb?.(r), 0); },
      connect() {
        const onM: ((m: unknown) => void)[] = [];
        const send = (m: unknown) => onM.forEach((f) => f(copy(m)));
        listeners.add(send);
        if (sc.helper) setTimeout(() => { send({ type: "windowsVolume", volume: vol }); send({ type: "global", status: g }); }, 20);
        return {
          postMessage(m: any) {
            setTimeout(() => {
              if (m.type === "ping") return;
              const r: any = { type: "reply", id: m.id, ok: false };
              if (!sc.helper) r.http = 503;
              else if (m.type === "set") { const x = handle("port", "PUT", "/api/system-volume", m.body); r.ok = x.http === 200; }
              else if (m.type === "status") { r.ok = true; r.status = handle("port", "GET", "/api/status", undefined).data; }
              else if (m.type === "autostart") { r.ok = true; handle("port", "PUT", "/api/autostart", { enabled: m.on }); }
              else if (m.type === "global") { const x = handle("port", m.method, m.path, m.body); r.ok = x.http < 300; r.http = x.http; r.data = x.data; }
              send(r);
            }, 5);
          },
          disconnect() {},
          onMessage: { addListener: (f: (m: unknown) => void) => onM.push(f) },
          onDisconnect: { addListener() {} },
        };
      },
    },
  };
}

/** The extension's popup: a fake chrome API (storage, tabs, runtime) and the same fake helper socket. */
function popupFakes(o: { mode: string; webDb: number; live: boolean; on: boolean; settings: unknown }) {
  const w = window as any;
  const store: Record<string, unknown> = { settings: o.settings, mode: o.mode, webVolumeDb: o.webDb, liveCorrection: o.live };
  const status = { readings: { lufs: -16.8, shortLufs: -15.9, correctionDb: 1.2, limiterDb: 0, held: false, on: o.live }, volumeDb: o.mode === "web" ? null : -9.5, source: o.mode === "web" ? "web" : "system", globalOn: false };
  w.chrome = {
    runtime: { sendMessage: async (m: any) => (m?.type === "status" ? status : m?.type === "start" ? { ok: true } : undefined), onMessage: { addListener() {} } },
    tabs: { query: async () => [{ id: 1 }], create() {}, update() {} },
    tabCapture: { getCapturedTabs: async () => (o.on ? [{ tabId: 1, status: "active" }] : []) },
    storage: { local: { get: async (k: string) => ({ [k]: store[k] }), set: async (v: object) => void Object.assign(store, v) }, onChanged: { addListener() {} } },
  };
}

/** Helpers every page gets: the first visible element with this selector (and text). */
function helpers() {
  (window as any).__f = (sel: string, text?: string) =>
    [...document.querySelectorAll<HTMLElement>(sel)].find((e) => { const r = e.getBoundingClientRect(); return (r.width > 0 || r.height > 0) && (!text || (e.textContent ?? "").trim().includes(text)); }) ?? null;
}
const inject = (fn: Function, ...args: unknown[]) => `(${fn})(${args.map((a) => JSON.stringify(a)).join(",")})`;

// ---------- the invented library ----------
const LONG_TITLE = "A Very Long Title That Keeps Going Past Every Column Until It Has To Be Cut Short, Part Two (Extended Studio Mix)";
const LONG_SONG = "Quiet Hours Recording, Take 14 - Remastered Live Session at the Old Quarry Theatre with the Full Orchestra and Guest Choir (2019)";
const ALBUMS: { artist: string; album: string; year: number; hue: number; titles: string[] }[] = [
  { artist: "Velvet Harbour", album: "Low Tide Letters", year: 2019, hue: 205, titles: ["Salt and Lantern", "Paper Boats", "Harbour Lights at Four", "The Slow Ferry", "Seven Knots", "Letters Home"] },
  { artist: "Moonlit Cartographers", album: "Maps of Nowhere", year: 2021, hue: 265, titles: ["North of Here", "Folded Horizon", LONG_TITLE, "Compass Rose", "Blank Margins"] },
  { artist: "Orla Quint", album: "Glass Orchard", year: 2017, hue: 140, titles: ["Windfall", "Pear Season", "Glasshouse", "Quiet Branches", "Cold Frame", "Last Apple"] },
  { artist: "Static Meadow", album: "Field Recordings 1-9", year: 2022, hue: 35, titles: ["Hum", "Cricket Radio", "Long Grass", "Pylon Song", "Dew", "Morning Static"] },
  { artist: "The Brass Orchard", album: "Copper Sundays", year: 2015, hue: 20, titles: ["Sunday Parade", "Trombone Rain", "Copper Kettle", "Slow Waltz for Tuba", "Encore in Orange"] },
  { artist: "Lumen & Fern", album: "Night Garden", year: 2023, hue: 170, titles: ["Moth Light", "Fern Hours", "Moonflower", "Soft Static", "Under the Leaves", "Dawn Chorus", "Closing Gate"] },
  { artist: "Nine Tangerines", album: "Citrus Weather", year: 2018, hue: 50, titles: ["Zest", "Pith and Peel", "Sunny Side Up", "Orange Hour", "Rind"] },
  { artist: "Paper Lantern Choir", album: "Small Hours", year: 2020, hue: 330, titles: ["Hush", "Candle Math", "Lullaby for Engines", "Small Hours", "Wick"] },
];
const rnd = (n: number) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };
function library() {
  let id = 0;
  const tracks = ALBUMS.flatMap((a, ai) => a.titles.map((title, i) => {
    const gain = +(-3.5 + rnd(ai * 31 + i) * 5).toFixed(2), dur = 150 + Math.floor(rnd(ai * 7 + i * 3) * 150);
    return {
      id: ++id, folderId: 1, path: `${a.artist}/${a.album}/${String(i + 1).padStart(2, "0")} ${title}.flac`, size: dur * 40000, mtime: 1_700_000_000_000,
      title, artist: a.artist, albumArtist: a.artist, album: a.album, trackNo: i + 1, discNo: 1, year: a.year, genre: "Demo", durationSec: dur,
      trackGainDb: gain, albumGainDb: gain + 0.4, hasArt: true, art: `album:${a.artist}\u0000${a.album}`, format: "flac", addedAt: 1_760_000_000_000 + id * 1000,
      loudnessLufs: -18 - gain, trackPeak: 0.93, measured: false,
    };
  }));
  return { tracks, covers: ALBUMS.map((a, i) => ({ key: `album:${a.artist}\u0000${a.album}`, hue: a.hue, style: i })) };
}

// The player always starts at full volume (backend-web.ts), so the demo volume is set by clicking the slider: the header then shows about 50 to 60%.
const DEMO_VOLUME_FRAC = 0.45;
const NAMES = { bass: "Bass", treble: "Treble" };
const EARS: EarResult[] = [
  { id: "ear-a", at: Date.UTC(2026, 4, 2, 19, 30), song: "Velvet Harbour - Salt and Lantern", names: NAMES, points: [
    { levelDb: 50, marker: "zero", name: "Barely audible", boosts: { bass: 9.7, treble: 6 } },
    { levelDb: 68, marker: "low", name: "Quiet", boosts: { bass: 6.4, treble: 3.9 } },
    { levelDb: 80, marker: "high", name: "Normal", boosts: { bass: 2.2, treble: 1.1 } },
  ] },
  { id: "ear-long", at: Date.UTC(2026, 3, 18, 21, 5), song: LONG_SONG, names: NAMES, points: [
    { levelDb: 68, marker: "low", name: "Quiet", boosts: { bass: 7.1, treble: 4.4 } },
    { levelDb: 80, marker: "high", name: "Normal", boosts: { bass: 2.9, treble: 1.6 } },
  ] },
];

interface Opts { width?: number; height?: number; path?: string; sc: Partial<Sc>; ls: Record<string, unknown>; settings: (s: Settings) => void; seed: boolean }
const NAV = (settings: string | null, extra: object = {}) => ({ view: { kind: "albums" }, stack: [], ahead: [], settings, eqTab: "preview", mainPage: "sound", ...extra });
const settingsFor = (o: Opts): Settings => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.earResults = structuredClone(EARS);
  o.settings(s);
  return s;
};

/** Written to the page's IndexedDB and localStorage before the app starts (runs in the page). */
async function seedPage(d: { ls: Record<string, string>; tracks: any[]; covers: { key: string; hue: number; style: number }[] }) {
  localStorage.clear();
  for (const [k, v] of Object.entries(d.ls)) localStorage.setItem(k, v);
  if (!d.tracks.length) return;
  const db: IDBDatabase = await new Promise((res, rej) => {
    const r = indexedDB.open("dreepy", 2);
    r.onupgradeneeded = () => {
      for (const s of ["folders", "tracks", "playlists"]) r.result.createObjectStore(s, { keyPath: "id", autoIncrement: true });
      r.result.createObjectStore("curves", { keyPath: "id" }); r.result.createObjectStore("art"); r.result.createObjectStore("brir");
    };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const rand = (n: number) => { const x = Math.sin(n * 78.233) * 43758.5453; return x - Math.floor(x); };
  const cover = (hue: number, style: number) => {
    const c = document.createElement("canvas"); c.width = c.height = 320;
    const x = c.getContext("2d")!, hs = (h: number, s: number, l: number) => `hsl(${(h + 360) % 360} ${s}% ${l}%)`;
    const g = x.createLinearGradient(0, 0, 320, 320); g.addColorStop(0, hs(hue, 60, 22)); g.addColorStop(1, hs(hue + 50, 70, 52));
    x.fillStyle = g; x.fillRect(0, 0, 320, 320);
    const k = style % 4;
    for (let i = 0; i < 9; i++) {
      const a = rand(style * 10 + i), b = rand(style * 10 + i + 50), r = 20 + rand(style * 10 + i + 90) * 90;
      x.fillStyle = hs(hue + i * 22, 70, 40 + i * 4); x.globalAlpha = 0.55;
      x.beginPath();
      if (k === 0) x.arc(a * 320, b * 320, r, 0, 7);
      else if (k === 1) { x.save(); x.translate(160, 160); x.rotate(0.6); x.fillRect(-200 + i * 45, -200, 16 + r / 6, 400); x.restore(); }
      else if (k === 2) { x.strokeStyle = hs(hue + i * 22, 75, 62); x.lineWidth = 6; x.arc(160, 190, 18 + i * 17, Math.PI, 0); x.stroke(); x.globalAlpha = 0; }
      else { x.moveTo(a * 320, b * 320); x.lineTo(a * 320 + r, b * 320 + r * 0.4); x.lineTo(a * 320 - r * 0.3, b * 320 + r); }
      x.fill();
    }
    x.globalAlpha = 0.9; x.fillStyle = hs(hue + 160, 80, 85); x.beginPath(); x.arc(230, 90, 26, 0, 7); x.fill();
    return new Promise<Blob>((res) => c.toBlob((b) => res(b!), "image/jpeg", 0.9));
  };
  const blobs = await Promise.all(d.covers.map((c) => cover(c.hue, c.style)));
  const tx = db.transaction(["folders", "tracks", "art"], "readwrite");
  tx.objectStore("folders").put({ id: 1, path: "Demo Music" });
  for (const t of d.tracks) tx.objectStore("tracks").put(t);
  d.covers.forEach((c, i) => tx.objectStore("art").put(blobs[i], c.key));
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  db.close();
}

// ---------- the browser ----------
function findBrowser(): string {
  const env = process.env.BROWSER;
  const list = [env, "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/microsoft-edge"];
  const found = list.find((p) => p && existsSync(p));
  if (!found) throw new Error("No Edge or Chrome found: set BROWSER to its path");
  return found;
}

type Ev = { method: string; params: any; sessionId?: string };
export class Cdp {
  private n = 0;
  private waiting = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>();
  private subs = new Set<(e: Ev) => void>();
  private constructor(private ws: WebSocket) {
    ws.onmessage = (m) => {
      const j = JSON.parse(String(m.data));
      if (j.id) { const w = this.waiting.get(j.id); this.waiting.delete(j.id); if (w) j.error ? w.no(new Error(`${j.error.message}`)) : w.ok(j.result); }
      else for (const f of this.subs) f(j);
    };
  }
  static open(url: string): Promise<Cdp> {
    return new Promise((ok, no) => { const ws = new WebSocket(url); ws.onopen = () => ok(new Cdp(ws)); ws.onerror = () => no(new Error("DevTools socket failed")); });
  }
  send(method: string, params: object = {}, sessionId?: string): Promise<any> {
    const id = ++this.n;
    return new Promise((ok, no) => {
      // a promise in the page that never settles fails the check, it does not hang it
      const late = setTimeout(() => { this.waiting.delete(id); no(new Error(`no answer to ${method} in 60 s: ${JSON.stringify(params).slice(0, 160)}`)); }, 60_000);
      this.waiting.set(id, { ok: (v) => { clearTimeout(late); ok(v); }, no: (e) => { clearTimeout(late); no(e); } });
      this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }
  on(f: (e: Ev) => void) { this.subs.add(f); return () => this.subs.delete(f); }
  close() { try { this.ws.close(); } catch {} }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class Page {
  errors: string[] = [];
  file = "";
  private constructor(private cdp: Cdp, private sid: string, private ctx: string, readonly base: string) {}
  static async open(cdp: Cdp, base: string, width = W, height = H): Promise<Page> {
    const { browserContextId } = await cdp.send("Target.createBrowserContext", { disposeOnDetach: true }); // own storage per scene
    const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank", browserContextId });
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
    const p = new Page(cdp, sessionId, browserContextId, base);
    cdp.on((e) => {
      if (e.sessionId !== sessionId) return;
      const x = e.params;
      if (e.method === "Runtime.exceptionThrown") p.errors.push(`uncaught: ${x.exceptionDetails.exception?.description ?? x.exceptionDetails.text}`);
      else if (e.method === "Runtime.consoleAPICalled" && x.type === "error") p.errors.push(`console.error: ${x.args.map((a: any) => a.value ?? a.description ?? "").join(" ")}`);
      else if (e.method === "Log.entryAdded" && x.entry.level === "error" && !/4478|BLOCKED_BY_CLIENT/.test(`${x.entry.url} ${x.entry.text}`)) p.errors.push(`log: ${x.entry.text} ${x.entry.url ?? ""}`);
    });
    for (const m of ["Page.enable", "Runtime.enable", "Log.enable", "Network.enable"]) await p.cmd(m);
    await p.cmd("Network.setBlockedURLs", { urls: ["*:4478*"] }); // the real helper is never contacted
    await p.cmd("Network.setBypassServiceWorker", { bypass: true });
    await p.cmd("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: SCALE, mobile: false });
    await p.cmd("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }, { name: "prefers-reduced-motion", value: "no-preference" }] });
    return p;
  }
  cmd(method: string, params: object = {}) { return this.cdp.send(method, params, this.sid); }
  async script(src: string) { await this.cmd("Page.addScriptToEvaluateOnNewDocument", { source: src }); }
  async eval<T = unknown>(expr: string): Promise<T> {
    const r = await this.cmd("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`eval failed: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}\n${expr.slice(0, 200)}`);
    return r.result.value as T;
  }
  async go(path: string) {
    const loaded = new Promise<void>((ok, no) => {
      const late = setTimeout(() => { off(); no(new Error(`${path} did not load in 60 s`)); }, 60_000);
      const off = this.cdp.on((e) => { if (e.sessionId === this.sid && e.method === "Page.loadEventFired") { clearTimeout(late); off(); ok(); } });
    });
    await this.cmd("Page.navigate", { url: this.base + path });
    await loaded;
  }
  /** Waits until the expression is truthy. */
  async until(expr: string, what = expr, ms = 15000) {
    for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(100)) if (await this.eval<boolean>(`!!(${expr})`).catch(() => false)) return;
    throw new Error(`timed out waiting for ${what}`);
  }
  /** Fonts loaded and animations over. */
  async settle(ms = 700) { await this.eval(`document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => r(0))))`); await sleep(ms); }
  async center(sel: string, text?: string): Promise<[number, number]> {
    const c = await this.eval<[number, number] | null>(`(() => { const e = __f(${JSON.stringify(sel)}, ${JSON.stringify(text ?? "")}); if (!e) return null; e.scrollIntoView({ block: "center", inline: "center" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    if (!c) throw new Error(`no visible ${sel}${text ? ` with "${text}"` : ""}`);
    return c;
  }
  async click(sel: string, text?: string) {
    const [x, y] = await this.center(sel, text);
    await this.mouse("mouseMoved", x, y); await this.mouse("mousePressed", x, y); await this.mouse("mouseReleased", x, y);
    await sleep(120);
  }
  mouse(type: string, x: number, y: number, down = type === "mousePressed") { return this.cmd("Input.dispatchMouseEvent", { type, x, y, button: down || type === "mouseReleased" ? "left" : "none", buttons: down ? 1 : 0, clickCount: 1 }); }
  /** Drags an <input type=range> by its thumb to `frac` of its width (past 0 or 1 it stops at the end; the preview sliders run loud to quiet from the left). */
  async drag(sel: string, frac: number) {
    const r = await this.eval<{ x: number; y: number; w: number; h: number; f: number }>(`(() => { const e = __f(${JSON.stringify(sel)}); e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); const f = (e.value - e.min) / (e.max - e.min); return { x: r.x, y: r.y + r.height / 2, w: r.width, h: r.height, f: getComputedStyle(e).direction === "rtl" ? 1 - f : f }; })()`);
    const from = r.x + 12 + r.f * (r.w - 24), to = Math.min(r.x + r.w - 1, Math.max(r.x + 1, r.x + 12 + frac * (r.w - 24)));
    await this.mouse("mouseMoved", from, r.y); await this.mouse("mousePressed", from, r.y);
    for (let i = 1; i <= 10; i++) { await this.mouse("mouseMoved", from + ((to - from) * i) / 10, r.y, true); await sleep(20); }
    await this.mouse("mouseReleased", to, r.y);
  }
  /** Sets an <input type=range> (also select, text) like the user: the value, then input and change. */
  async setValue(sel: string, v: string | number, text?: string) {
    await this.eval(`(() => { const e = __f(${JSON.stringify(sel)}, ${JSON.stringify(text ?? "")}); const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), "value").set; set.call(e, ${JSON.stringify(String(v))}); e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    await sleep(100);
  }
  /** Every scrolled area back to its top. */
  top() { return this.eval(`document.querySelectorAll("*").forEach((e) => { if (e.scrollTop) e.scrollTop = 0; })`); }
  async rect(sel: string, text?: string) {
    return this.eval<{ x: number; y: number; width: number; height: number }>(`(() => { const e = __f(${JSON.stringify(sel)}, ${JSON.stringify(text ?? "")}); const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`);
  }
  /** A webp (CDP's own, so even the album grid stays small) of the window, or of the union of these elements (plus `pad` px). */
  async shot(clip?: string[], pad = 12, file = this.file) {
    let c: { x: number; y: number; width: number; height: number; scale: number } | undefined;
    if (clip) {
      const rs = await Promise.all(clip.map((s) => this.rect(s)));
      const x0 = Math.max(0, Math.min(...rs.map((r) => r.x)) - pad), y0 = Math.max(0, Math.min(...rs.map((r) => r.y)) - pad);
      const x1 = Math.min(W, Math.max(...rs.map((r) => r.x + r.width)) + pad), y1 = Math.min(H, Math.max(...rs.map((r) => r.y + r.height)) + pad);
      c = { x: x0, y: y0, width: x1 - x0, height: y1 - y0, scale: 1 };
    }
    const { data } = await this.cmd("Page.captureScreenshot", { format: "webp", quality: 90, ...(c ? { clip: c } : {}) });
    writeFileSync(file, Buffer.from(data, "base64"));
  }
  async close() {
    await this.cdp.send("Target.disposeBrowserContext", { browserContextId: this.ctx }).catch(() => {});
  }
}


// ---------- scenes ----------
/** Made up for the demo song: a line every 6 seconds from 0:20. */
const LYRICS = ["Streetlights hum along the bay", "Every window turning blue", "I have walked this road all day", "Every corner leads to you", "", "Hold the line, hold the night", "Let the radio play low", "We were never quite in time", "But we always seem to know", "", "Paper boats on silver rain", "Drifting slowly out of view", "Take the long way home again", "Every corner leads to you", "", "Hold the line, hold the night", "Let the radio play low"]
  .map((l, i) => `[${String(Math.floor((20 + i * 6) / 60)).padStart(2, "0")}:${String((20 + i * 6) % 60).padStart(2, "0")}.00]${l}`).join("\n");
interface Scene { name: string; opts: Partial<Opts>; run: (p: Page) => Promise<void>; popup?: { mode: string; webDb: number; on: boolean } }
const nav = (settings: string | null, extra: object = {}) => ({ "dreepy.nav": NAV(settings, extra) });
const play = { "dreepy.playback": { ids: [1, 2, 3, 4, 5, 6], index: 1, timeSec: 83, shuffle: false, repeat: "off", loop: null } };
const MUSIC = { sc: {}, ls: { "dreepy.mode": "\"music\"" } };
/** The player, with the helper and the extension there (the player is only there in its own place). */
const TABS = { sc: READY, ls: { "dreepy.mode": "\"music\"", "dreepy.helperSeen": "1" } };
const COMPUTER: Partial<Sc> = { ext: true, helper: true, global: { supported: true, enabled: true, active: true, loudness: true, lufs: -14.2, correctionDb: -2.1, gainDb: -2.1 } };
const modePage = (m: string, sc: Partial<Sc>): Partial<Opts> => ({ sc, ls: { "dreepy.mode": JSON.stringify(m), ...(sc.helper ? { "dreepy.helperSeen": "1" } : {}), ...play, ...nav("main", { mainPage: "gear" }) } });
const eqPage = (tab: string, preview: object = {}): Partial<Opts> => ({ ...TABS, ls: { ...TABS.ls, ...play, ...nav("equalizer", { eqTab: tab }), "dreepy.preview": { view: "response", follow: false, slider: null, earId: null, fitKind: "power", showFit: true, ...preview } } });
const LEVEL = `input[aria-label="Preview level"]`;
const text = (t: string) => `document.body.innerText.includes(${JSON.stringify(t)})`;

const openMenu = async (p: Page) => { await p.until(`__f(".mode")`); await sleep(1000); await p.click(".mode"); await p.until(`__f("[role=menu]")`); await p.settle(600); };
// outside the player's place the settings stand where the player would be (no player bar)
const SETTINGS = `__f(".sound, .page-title")`;
/** A row of the Sound page. */
const row = async (p: Page, label: string) => { await p.click(".sound .row", label); await sleep(400); };
const waitApp = (p: Page, t?: string) => p.until(`(location.pathname.startsWith("/settings") ? ${SETTINGS} : __f("footer") && (document.body.innerText.includes("45 tracks") || ${SETTINGS} || __f("nav.collapsed")))${t ? ` && ${text(t)}` : ""}`, "the app");
/** The app is up; the player volume is set to a normal listening level (not for --check, which starts from the app's own default). */
const ready = async (p: Page, t?: string, quiet = true) => {
  await waitApp(p, t);
  if (!quiet || await p.eval<boolean>(`location.pathname.startsWith("/settings")`)) return;
  const r = await p.rect("[aria-label='Player volume']");
  const x = r.x + r.width * DEMO_VOLUME_FRAC, y = r.y + r.height / 2;
  await p.mouse("mouseMoved", x, y); await p.mouse("mousePressed", x, y); await p.mouse("mouseReleased", x, y);
  await p.mouse("mouseMoved", 3, 3); // off the slider, so its tooltip goes
  await sleep(300);
};
const full: Scene["run"] = async (p) => { await p.settle(1000); await p.shot(); };
const whole = (name: string, opts: Partial<Opts>, waitFor?: string): Scene => ({ name, opts, run: async (p) => { await ready(p, waitFor); await full(p); } });
const range = (p: Page, frac: number) => p.eval(`(() => { const e = __f(${JSON.stringify(LEVEL)}); return { v: +e.min + (e.max - e.min) * ${frac} }; })()`).then((r: any) => p.setValue(LEVEL, r.v));
const sec = (title: string) => `[...document.querySelectorAll(".set-sec")].find((s) => s.querySelector("h3")?.textContent.trim() === ${JSON.stringify(title)})`;


// Set by ear steps: Start, Next (map), Plot values at three volumes (levels in dB; the system volume of the scenes reaches them), Use this sound.
const earOpts = { ...eqPage("ear"), sc: { ...READY, vol: 0.55 } };
const earStart = async (p: Page) => { await p.click("button", "Start Set by ear"); await sleep(400); };
const earNext = async (p: Page) => { await p.click("button", "Next: map the sound"); await sleep(500); };
const toastOff = (p: Page) => p.eval(`document.querySelectorAll("[role=alert] button, .toast button").forEach((b) => b.click())`);
const earDot = async (p: Page, level: number, bass: number, treble: number) => {
  await p.setValue(".ear input[aria-label='Volume']", level);
  await p.setValue("input[aria-label='Bass boost, dB']", bass); await p.setValue("input[aria-label='Treble boost, dB']", treble);
  await p.click("button", "Plot values"); await sleep(200);
};
const earPlot = async (p: Page) => { await earDot(p, 78, 2.6, 1.4); await earDot(p, 68, 6, 3.6); await earDot(p, 58, 9, 5.5); };
const earUse = async (p: Page) => { await p.click("button", "Use this sound"); await sleep(500); };

const SCENES: Scene[] = [
  whole("albums", { ...MUSIC, ls: { ...MUSIC.ls, ...play } }),
  { name: "place-menu", opts: MUSIC, run: async (p) => { await ready(p); await openMenu(p); await p.shot([".mode", "[role=menu]"], 16); } },
  { name: "place-menu-ready", opts: TABS, run: async (p) => { await ready(p); await p.until(text("Helper") + " || true"); await openMenu(p); await p.shot([".mode", "[role=menu]"], 16); } },
  whole("sound", { ...TABS, ls: { ...TABS.ls, ...play, ...nav("main") } }, "Listening on"),
  { name: "sound-need", opts: { ...MUSIC, ls: { ...MUSIC.ls, ...play, ...nav("main") } }, run: async (p) => { await ready(p); await p.click("[data-place=browser]"); await sleep(600); await full(p); } },
  whole("where-player", { ...modePage("music", {}) }, "Optional"),
  whole("where-missing", modePage("web", {}), "Not found yet"),
  whole("where-tabs", modePage("tabs", READY), "Follow system volume"),
  whole("where-web", modePage("web", { ...READY, helper: false, webDb: -8 }), "Even loudness"),
  whole("where-computer", modePage("computer", COMPUTER), "Gain applied"),
  whole("where-computer-even", modePage("computer", { ...COMPUTER, global: { ...COMPUTER.global, loudness: false, lufs: null, correctionDb: 0 } }), "Already evened out"),
  { name: "theatre", opts: { ...MUSIC, ls: { ...MUSIC.ls, ...play, "sev-ui": { lyricsWeb: true } } }, run: async (p) => { await ready(p); await p.click("footer [data-theatre]"); await p.until(`document.querySelectorAll(".theatre button.line").length > 5`, "the lyrics"); await p.click(".theatre header button[aria-label='Queue']"); await p.mouse("mouseMoved", 3, 3); await full(p); } },
  { name: "lyrics", opts: { ...MUSIC, ls: { ...MUSIC.ls, ...play, "sev-ui": { queueOpen: false, lyricsOpen: true, lyricsWeb: true } } }, run: async (p) => { await ready(p); await p.until(`document.querySelectorAll("button.line").length > 5`, "the lyrics"); await full(p); } },
  whole("spatial", { ...MUSIC, ls: { ...MUSIC.ls, ...play, ...nav("main", { mainPage: "spatial" }) } }, "KEMAR head"),
  whole("about", { ...MUSIC, ls: { ...MUSIC.ls, ...play, ...nav("main", { mainPage: "about" }) } }, "Open guide"),
  { name: "boost-fine", opts: eqPage("preview"), run: async (p) => { await ready(p); await p.eval(`__f(".sec-title", "Bands").scrollIntoView({ block: "start" })`); await full(p); } },
  { name: "boost-edit", opts: eqPage("preview"), run: async (p) => { await ready(p); await p.click('[aria-label="Edit Bass"]'); await p.eval(`__f(".sec-title", "Bands").scrollIntoView({ block: "start" })`); await full(p); } },
  { name: "boost", opts: eqPage("preview", { view: "volume" }), run: async (p) => { await ready(p); await range(p, 0.2); await p.top(); await full(p); } },
  { name: "boost-out", opts: eqPage("preview", { view: "volume" }), run: async (p) => { await ready(p); await range(p, 0.2); await sleep(1500); await p.drag(LEVEL, 1.5); await sleep(2500); await p.top(); await sleep(300); await full(p); } },
  whole("response", eqPage("preview", { view: "response" })),
  whole("eq-bands", eqPage("peq")),
  whole("advanced", { ...MUSIC, ls: { ...MUSIC.ls, ...play, ...nav("main", { mainPage: "advanced" }) } }, "Live math"),
  { name: "advanced-output", opts: { sc: COMPUTER, ls: { "dreepy.mode": "\"computer\"", "dreepy.helperSeen": "1", ...play, ...nav("main", { mainPage: "output" }) } }, run: async (p) => { await ready(p); await p.until(text("Most without clipping"), "the pregain"); await full(p); } },
  { name: "advanced-files", opts: { sc: COMPUTER, ls: { "dreepy.mode": "\"computer\"", "dreepy.helperSeen": "1", ...play, ...nav("main", { mainPage: "output" }) } }, run: async (p) => { await ready(p); await p.until(text("Files"), "the files"); await p.eval(`${sec("Files")}.scrollIntoView({ block: "end" })`); await full(p); } },
  whole("lab", { ...MUSIC, ls: { ...MUSIC.ls, ...play, ...nav("main", { mainPage: "lab" }) }, settings: (s) => { s.loudnessLab = { ...DEFAULT_LOUDNESS_LAB, mode: "hybrid" }; } }, "EQ strength"),
  { name: "magic-finder", opts: { ...TABS, ls: { ...TABS.ls, ...play, ...nav("main", { mainPage: "magic" }) } }, run: async (p) => { await ready(p, "Magic finder"); for (const [label, v] of [["Sensitivity", 121], ["Amp output", 1]]) await p.eval(`{ const i = [...document.querySelectorAll(".finder label")].find((l) => l.textContent.startsWith(${JSON.stringify(label)})).querySelector("input"); i.value = "${v}"; i.dispatchEvent(new Event("change", { bubbles: true })); }`); await sleep(4000); await p.click(".finder button", "Find my values"); await sleep(3600); await p.eval(`__f(".finder").scrollIntoView({ block: "start" })`); await full(p); } },
  whole("set-by-ear", { ...eqPage("ear"), ls: { ...eqPage("ear").ls, "dreepy.earActive": "\"ear-a\"" } }),
  { name: "markers", opts: { ...TABS, ls: { ...TABS.ls, ...play, ...nav("main", { mainPage: "gear" }) } }, run: async (p) => { await ready(p); await p.eval(`${sec("Volume markers")}.scrollIntoView({ block: "start" })`); await full(p); } },
  { name: "long-names", opts: eqPage("preview", { view: "volume", earId: "ear-long" }), run: async (p) => { await ready(p); await range(p, 0.2); await p.eval(`__f(".ear select").scrollIntoView({ block: "end" })`); await full(p); } },
  whole("sidebar-wave", { ...TABS, ls: { ...TABS.ls, ...play, "sev-ui": { sidebarVis: "wave" } } }),
  whole("sidebar-collapsed", { ...TABS, ls: { ...TABS.ls, ...play, "sev-ui": { collapsed: true } } }),
  whole("visualisers", { ...MUSIC, ls: { ...MUSIC.ls, ...play, ...nav("main", { mainPage: "visualiser" }) } }, "Sidebar visualiser"),
  whole("library", { ...MUSIC, ls: { ...MUSIC.ls, ...play, ...nav("library") } }),
  { name: "volume", opts: { sc: { ...READY, vol: 0.5 }, ls: { ...TABS.ls, ...play, ...nav("main", { mainPage: "gear" }) } }, run: async (p) => { await ready(p); await p.settle(600); await p.top(); await full(p); } },
  { name: "ear-start", opts: { ...eqPage("ear"), ls: { ...eqPage("ear").ls, "dreepy.earActive": "\"\"" } }, run: async (p) => { await ready(p); await full(p); } },
  { name: "ear-markers", opts: earOpts, run: async (p) => { await ready(p); await earStart(p); await toastOff(p); await full(p); } },
  { name: "ear-map", opts: earOpts, run: async (p) => { await ready(p); await earStart(p); await earNext(p); await toastOff(p); await full(p); } },
  { name: "ear-result", opts: earOpts, run: async (p) => { await ready(p); await earStart(p); await earNext(p); await earPlot(p); await toastOff(p); await p.eval(`__f("table.dots").scrollIntoView({ block: "end" })`); await full(p); } },
  { name: "ear-saved", opts: earOpts, run: async (p) => { await ready(p); await earStart(p); await earNext(p); await earPlot(p); await earUse(p); await toastOff(p); await p.top(); await full(p); } },
  { name: "popup-web", opts: { sc: { helper: false } }, popup: { mode: "web", webDb: -12, on: true }, run: async (p) => { await p.settle(); await p.shot(["body"], 0); } },
  { name: "popup-off", opts: { sc: { helper: false } }, popup: { mode: "web", webDb: -12, on: false }, run: async (p) => { await p.settle(); await p.shot(["body"], 0); } },
  { name: "popup-system", opts: { sc: { helper: true, vol: 0.62 } }, popup: { mode: "tabs", webDb: 0, on: true }, run: async (p) => { await p.until(text("62%")); await p.settle(); await p.shot(["body"], 0); } },
];

// the hub and the guide: no library is needed, the helper and the extension are the fake ones
const box = (name: string, t: string) => `[...document.querySelectorAll(".box")].some((b) => b.querySelector("h2")?.textContent === ${JSON.stringify(name)} && b.querySelector(".status")?.textContent === ${JSON.stringify(t)})`;
const hubWait = `__f(".hub-grid") && ${box("Helper", "Connected")} && ${box("Extension", "Connected")}`;
const HUB: Partial<Opts> = { ...TABS, seed: false, path: "/" };
const onHub = (p: Page) => p.until(hubWait, "the hub");
SCENES.push(
  { name: "hub", opts: { ...HUB, height: 900 }, run: async (p) => { await onHub(p); await p.settle(); await p.shot(); } },
  { name: "hub-narrow", opts: { ...HUB, width: 420, height: 1100 }, run: async (p) => { await onHub(p); await p.settle(); await p.shot(); } },
  { name: "hear", opts: { ...HUB, path: "/start", seed: false, height: 720, width: 1100 }, run: async (p) => { await p.until(`__f(".play") && !__f(".play").disabled`, "the first screen"); await p.click(".play"); await p.until(`__f(".hear .play").textContent.includes("Stop sound")`, "playing"); await p.settle(600); await p.shot(); } },
  { name: "settings-narrow", opts: { ...HUB, path: "/settings", width: 420, height: 900 }, run: async (p) => { await p.until(text("Listening on"), "the settings"); await p.settle(); await p.shot(); } },
  { name: "settings-page", opts: { ...HUB, path: "/settings", seed: false, height: 900 }, run: async (p) => { await p.until(text("Listening on"), "the settings"); await p.settle(); await p.shot(); } },
  { name: "docs-binaural", opts: { ...HUB, path: "/docs/better-binaural", height: 900 }, run: async (p) => { await p.until(`__f(".doc h1")?.textContent.includes("Better binaural")`, "the page"); await p.settle(); await p.shot(); } },
  { name: "docs-page", opts: { ...HUB, path: "/docs/helper", height: 900 }, run: async (p) => { await p.until(`__f(".doc h1") && document.querySelector(".doc img")?.naturalWidth > 0`, "the guide page"); await p.settle(); await p.shot(); } },
);

/** What docs/screenshots holds: the scenes the guide and the README use. The others run by name. */
const DOC_SCENES = ["albums", "theatre", "lyrics", "library", "volume", "place-menu", "place-menu-ready", "hub", "hear", "sound", "sound-need", "where-tabs", "where-web", "where-computer", "where-computer-even", "spatial", "boost-fine", "boost-edit",
  "boost", "boost-out", "response", "markers", "ear-start", "ear-markers", "ear-map", "ear-result", "ear-saved", "popup-web", "popup-system"];

// ---------- running ----------
const MIME: Record<string, string> = { html: "text/html", js: "text/javascript", css: "text/css", json: "application/json", png: "image/png", ttf: "font/ttf", otf: "font/otf", svg: "image/svg+xml", webmanifest: "application/manifest+json" };
export function serve() {
  const roots = [join(ROOT, "dist", "pwa"), join(ROOT, "extension", "dist")];
  return Bun.serve({
    hostname: "127.0.0.1", port: 0,
    fetch(req) {
      const path = decodeURIComponent(new URL(req.url).pathname);
      if (path === "/seed") return new Response("<!doctype html><title>seed</title>", { headers: { "content-type": "text/html" } });
      const ext = path.startsWith("/ext/");
      const page = !ext && !/\.\w+$/.test(path); // /, /player, /docs/...: the one page, as the rewrite in vercel.json does
      const file = join(roots[ext ? 1 : 0]!, ext ? path.slice(5) : page ? "index.html" : path.slice(1));
      if (file.includes("..") || !existsSync(file)) return new Response(null, { status: path === "/favicon.ico" ? 204 : 404 });
      return new Response(readFileSync(file), { headers: { "content-type": MIME[file.slice(file.lastIndexOf(".") + 1)] ?? "application/octet-stream", "cache-control": "no-store" } });
    },
  });
}

/** Opens a page for a scene: fakes and seed in place, the app (or popup) loaded. */
export async function open(cdp: Cdp, base: string, o: Partial<Opts>, popup?: Scene["popup"]): Promise<Page> {
  const opts: Opts = { sc: {}, ls: {}, settings: () => {}, seed: true, ...o };
  const sc: Sc = { ...SC, ...opts.sc };
  const p = await Page.open(cdp, base, popup ? POPUP_W : opts.width ?? W, popup ? 900 : opts.height ?? H);
  await p.script(inject(helpers));
  await p.script(inject(fakes, popup ? { ...sc, ext: false } : sc));
  if (popup) {
    await p.script(inject(popupFakes, { mode: popup.mode, webDb: popup.webDb, live: true, on: popup.on, settings: structuredClone(DEFAULT_SETTINGS) }));
    await p.go("/ext/popup.html");
    return p;
  }
  const ls: Record<string, string> = { "dreepy:settings": JSON.stringify(settingsFor(opts)) };
  for (const [k, v] of Object.entries(opts.ls)) if (v !== undefined) ls[k] = typeof v === "string" ? v : JSON.stringify(v);
  await p.go("/seed");
  const lib = library();
  Object.assign(lib.tracks.find((t: any) => t.id === 2)!, { webLyrics: LYRICS });
  await p.eval(`(${seedPage})(${JSON.stringify({ ls, tracks: opts.seed ? lib.tracks : [], covers: lib.covers })})`);
  await p.go(opts.path ?? "/player");
  return p;
}

export async function launch(): Promise<{ cdp: Cdp; stop: () => Promise<void> }> {
  const dir = mkdtempSync(join(tmpdir(), "dreepy-shots-"));
  const proc = Bun.spawn([findBrowser(), "--headless=new", "--mute-audio", "--remote-debugging-port=0", `--user-data-dir=${dir}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions",
    "--lang=en-US", "--hide-scrollbars", "--force-color-profile=srgb", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "about:blank"], { stdout: "ignore", stderr: "ignore" });
  // only the process started here is killed, and its profile removed
  const stop = async () => { try { proc.kill(); await proc.exited; } catch {} await sleep(300); try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch {} };
  try {
    let port = 0;
    for (let i = 0; i < 100 && !port; i++) { await sleep(150); try { port = +readFileSync(join(dir, "DevToolsActivePort"), "utf8").split("\n")[0]!; } catch {} }
    if (!port) throw new Error("the browser did not start");
    const v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    return { cdp: await Cdp.open(v.webSocketDebuggerUrl), stop };
  } catch (e) { await stop(); throw e; }
}

// ---------- main ----------
async function main() {
  const args = process.argv.slice(2), ei = args.indexOf("--eval"), evalJs = ei >= 0 ? args.splice(ei, 2)[1] : ""; // --eval <js>: prints what the js gives after each scene ran
  const checking = args.includes("--check"), rest = args.filter((a) => !a.startsWith("--"));
  const names = SCENES.map((s) => s.name);
  const dir = rest.length && !names.includes(rest[0]!) ? rest.shift()! : "docs/screenshots";
  const want = rest.length ? rest : names.filter((n) => DOC_SCENES.includes(n));
  for (const n of want) if (!names.includes(n)) throw new Error(`unknown scene "${n}". Scenes: ${names.join(", ")}`);
  if (!existsSync(join(ROOT, "dist", "pwa", "index.html"))) throw new Error("dist/pwa is missing: bun run build:pwa");
  if (!checking) mkdirSync(dir, { recursive: true });
  const server = serve(), base = `http://127.0.0.1:${server.port}`;
  const { cdp, stop } = await launch();
  let bad = 0;
  try {
    if (checking) bad = await runChecks(cdp, base);
    else for (const name of want) {
      const sc = SCENES.find((s) => s.name === name)!;
      if (sc.popup && !existsSync(join(ROOT, "extension", "dist", "popup.html"))) { console.log(`${name}: skipped (bun run build:extension first)`); continue; }
      let p: Page | null = null;
      try {
        p = await open(cdp, base, sc.opts, sc.popup);
        p.file = join(dir, name + ".webp");
        await sc.run(p);
        if (evalJs) console.log(JSON.stringify(await p.eval(evalJs)));
        const errs = [...new Set(p.errors)];
        console.log(`${name}: ${p.file}${errs.length ? `  (${errs.length} errors)` : ""}`);
        for (const e of errs) console.log(`    ${e}`);
        bad += errs.length;
      } catch (e) {
        console.log(`${name}: FAILED ${e instanceof Error ? e.message : e}`); bad++;
        if (p) { for (const x of [...new Set(p.errors)]) console.log(`    ${x}`); console.log("    page: " + (await p.eval<string>("document.body.innerText.slice(0, 400)").catch(() => "?"))); }
      }
      finally { await p?.close(); }
    }
  } finally { cdp.close(); await stop(); server.stop(true); }
  process.exit(bad ? 1 : 0);
}
// ---------- --check: behaviour, not looks ----------
async function runChecks(cdp: Cdp, base: string): Promise<number> {
  let bad = 0;
  const check = (name: string, ok: boolean, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`); if (!ok) bad++; };
  const lsGet = (p: Page, k: string) => p.eval<any>(`JSON.parse(localStorage.getItem(${JSON.stringify(k)}) ?? "null")`);
  const saved = async (p: Page) => { await sleep(1200); return (await lsGet(p, "dreepy:settings")) as Settings; };
  const calls = (p: Page) => p.eval<{ method: string; path: string; body?: any }[]>(`window.__calls`);
  const use = async (name: string, o: Partial<Opts>, fn: (p: Page) => Promise<void>) => {
    if (only && !only.test(name)) return;
    let p: Page | null = null;
    try { p = await open(cdp, base, o); await ready(p, undefined, false); await sleep(800); await fn(p); }
    catch (e) { check(name, false, `error: ${e instanceof Error ? e.message : e}`); }
    finally { if (p) { for (const e of new Set(p.errors)) check(`${name}: no app errors`, false, e.slice(0, 160)); await p.close(); } }
  };
  const only = process.env.CHECK ? new RegExp(process.env.CHECK) : null; // CHECK="^\\((a|b)\\)": only these, so the groups can run side by side
  const pick = async (p: Page, title: string) => { await openMenu(p); await p.click("[role=menuitemradio]", title); await sleep(900); };

  // (a) the bottom of the sidebar: one click leads to the choice of looks, a double click does no more, and no button of the player bar
  // moves on the way
  await use("(a) sidebar visualiser", { ...TABS, ls: { ...TABS.ls, ...play } }, async (p) => {
    const bar = () => p.eval<string>(`[...document.querySelectorAll("footer .right button")].map((b) => Math.round(b.getBoundingClientRect().x)).join()`);
    const before = await bar();
    const atChoice = () => p.eval<boolean>(`(() => { const r = document.querySelector("#visualiser [role=radiogroup]")?.getBoundingClientRect(); return !!r && r.top >= 0 && r.bottom <= innerHeight; })()`);
    const leave = async () => { await p.eval(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }))`); await sleep(600); };
    check("(a) the label says what a click does", await p.eval<boolean>(`document.querySelector("nav .vis").getAttribute("aria-label").startsWith("Change visualiser")`));
    await p.click("nav .vis"); await sleep(900);
    check("(a) a click on the boost picture leads to the choice", await atChoice() && (await bar()) === before);
    await p.click("[data-look=wave]"); await leave();
    check("(a) the chosen look is in the sidebar", await p.eval<boolean>(`!!document.querySelector("nav .vis canvas")`));
    const [x, y] = await p.center("nav .vis");
    for (const n of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await p.cmd("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: n });
    await sleep(900);
    check("(a) a double click on a look leads to the choice, no further", await atChoice() && await p.eval<boolean>(`!document.querySelector("[role=menu], dialog")`) && (await lsGet(p, "sev-ui")).sidebarVis === "wave");
  });

  // (b) a place that lacks something shows its steps on the Sound page and the present place stays; the sound settings stay as they are and nothing is switched on
  await use("(b) place with missing parts", { ...MUSIC, ls: { ...MUSIC.ls, ...play } }, async (p) => {
    const before = JSON.stringify(await saved(p));
    for (const [m, need] of [["Whole computer", "helper"], ["Browser", "extension"]] as const) {
      await pick(p, m);
      const open = await p.eval<boolean>(`!!document.querySelector('.sound [data-need="${need}"] ol') && document.querySelector('[data-place=player]').getAttribute("aria-checked") === "true"`);
      const same = JSON.stringify(await saved(p)) === before, on = (await calls(p)).some((c) => c.body?.enabled === true);
      check(`(b) "${m}": the steps show, nothing else changes`, open && same && !on, `steps=${open} unchanged=${same} enabled=${on}`);
      await p.click(".sound header button", "Music"); await waitApp(p); await sleep(400);
    }
  });

  // (c) the system volume not followed, then followed again: the exact gear comes back
  await use("(c) gear round trip", { ...modePage("tabs", READY), settings: (s) => { Object.assign(s, structuredClone(KNOWN_GEAR)); } }, async (p) => {
    const flip = async () => { await p.click("[role=switch][aria-label='Follow system volume']"); await sleep(900); return saved(p); };
    const a = await saved(p), b = await flip(), c = await flip();
    check("(c) followed: exact gear to start with", a.gear.estimated === false);
    check("(c) not followed: gear estimated", b.gear.estimated === true);
    check("(c) followed again: exact", c.gear.estimated === false);
    const d = a.markers.map((m, i) => Math.abs(m.db - (c.markers[i]?.db ?? NaN)));
    check("(c) markers back within 0.05 dB", d.length > 0 && d.every((x) => x <= 0.05), `largest difference ${Math.max(...d).toFixed(3)} dB`);
  });

  // (d) Whole computer: table first, then PUT /api/global {enabled:true} once; leaving sends enabled:false
  await use("(d) whole computer", { ...TABS, ls: { ...TABS.ls, ...play } }, async (p) => {
    await pick(p, "Whole computer"); await sleep(800);
    const on = await calls(p), ti = on.findIndex((c) => c.path === "/api/global/table"), en = on.filter((c) => c.method === "PUT" && c.path === "/api/global" && c.body?.enabled === true);
    check("(d) enabled:true sent once", en.length === 1, `${en.length} times`);
    check("(d) the table comes before it", ti >= 0 && on.indexOf(en[0]!) > ti, `table at ${ti}, enable at ${en[0] ? on.indexOf(en[0]) : -1}`);
    const n = on.length;
    await p.click("[data-place=player]"); await sleep(800);
    const off = (await calls(p)).slice(n).filter((c) => c.method === "PUT" && c.path === "/api/global" && c.body?.enabled === false);
    check("(d) leaving sends enabled:false once", off.length === 1, `${off.length} times`);
  });

  // (e) volume change preview at the loudest slider position
  const ticks = (p: Page) => p.eval<string[]>(`[...document.querySelectorAll('svg[aria-label="Boost by volume"] text')].map((t) => t.textContent).filter((t) => /%$/.test(t))`);
  const maxTick = (t: string[]) => Math.max(...t.map((x) => parseFloat(x)));
  const nowIn = (p: Page) => p.eval<{ x: number; w: number }>(`(() => { const l = document.querySelector('svg[aria-label="Boost by volume"] .now-line'); return { x: +l.getAttribute("x1"), w: +l.closest("svg").getAttribute("width") }; })()`);
  await use("(e) volume change preview", { ...eqPage("preview", { view: "volume" }), settings: (s) => { Object.assign(s, structuredClone(KNOWN_GEAR)); }, ls: { ...eqPage("preview", { view: "volume" }).ls, ...play } }, async (p) => {
    await range(p, 0.2); await sleep(2000);
    const t0 = maxTick(await ticks(p)), n0 = await nowIn(p);
    check("(e) mid slider: now line inside the plot", n0.x >= 34 && n0.x <= n0.w - 16, `x=${n0.x.toFixed(0)} of ${n0.w}`);
    await p.drag(LEVEL, 1.5); await sleep(2500);
    const t1 = await ticks(p), n1 = await nowIn(p);
    check("(e) loudest: now line inside the plot", n1.x >= 34 && n1.x <= n1.w - 16, `x=${n1.x.toFixed(0)} of ${n1.w}`);
    check("(e) loudest: the axis still ends at 100%", t0 === 100 && maxTick(t1) === 100, `${t0}% -> ${maxTick(t1)}%`);
    check("(e) no tick says a negative %", !t1.some((x) => parseFloat(x) < 0), t1.join(" "));
    await range(p, 0.2); await sleep(3000);
    const t2 = await ticks(p), n2 = await nowIn(p);
    check("(e) back: now line inside, range back", n2.x >= 34 && n2.x <= n2.w - 16 && Math.abs(maxTick(t2) - t0) <= 1 && !t2.some((x) => parseFloat(x) < 0), `${maxTick(t2)}%`);
  });

  // (f) no volume in dB on the main pages
  const dbText = (p: Page) => p.eval<Record<string, string>>(`(() => {
    const top = [...document.querySelectorAll("*")].filter((e) => /^Settings \\//.test(e.innerText ?? "") && ![...e.children].some((c) => /^Settings \\//.test(c.innerText ?? ""))).at(0)?.parentElement;
    return { "player volume": __f("[aria-label='Player volume']")?.getAttribute("aria-valuetext") ?? "", "preview readout": __f(".numbers strong")?.innerText ?? "", header: top?.innerText ?? "" };
  })()`);
  const dbCheck = async (label: string, p: Page) => { for (const [k, v] of Object.entries(await dbText(p))) check(`(f) ${label}: ${k} has no dB`, !/\bdB\b/.test(v), JSON.stringify(v)); };
  for (const [label, o] of [["albums", { ...TABS, ls: { ...TABS.ls, ...play } }], ["volume boost", eqPage("preview", { view: "volume" })], ["frequency response", eqPage("preview", { view: "response" })], ["music mode", { ...eqPage("preview", { view: "volume" }), ls: { ...eqPage("preview", { view: "volume" }).ls, "dreepy.mode": "\"music\"" } }]] as const)
    await use(`(f) ${label}`, o, (p) => dbCheck(label, p));

  // (e) the scale does not move with the gain: at Low the preview still ends at 100%, and full player volume is below it
  await use("(e) scale at Low", { ...eqPage("preview"), settings: (s) => { s.preampDb = -20; } }, async (p) => {
    await p.eval(`(() => { const i = __f("input[aria-label='Preview level']"); i.value = i.max; i.dispatchEvent(new Event("input", { bubbles: true })); })()`); await sleep(300);
    const t = await p.eval<string>(`document.querySelector(".numbers strong").textContent`);
    check("(e) Low gain: the preview ends at 100%", t === "Volume 100%", t);
  });

  // (g) no sideways scrolling at 1280 and 800 px, and the Set by ear select holds its text
  const pages: [string, Partial<Opts>][] = [["albums", { ...TABS, ls: { ...TABS.ls, ...play } }], ["sound", { ...TABS, ls: { ...TABS.ls, ...play, ...nav("main") } }], ["loudness in the browser", modePage("tabs", READY)], ["loudness, parts missing", modePage("computer", {})], ["loudness whole computer", modePage("computer", COMPUTER)], ["spatial", { ...TABS, ls: { ...TABS.ls, ...nav("main", { mainPage: "spatial" }) } }], ["volume boost", eqPage("preview", { view: "volume", earId: "ear-long" })],
    ["frequency response", eqPage("preview")], ["eq bands", eqPage("peq")], ["set by ear", { ...eqPage("ear"), ls: { ...eqPage("ear").ls, "dreepy.earActive": "\"ear-long\"" } }], ["gear", { ...TABS, ls: { ...TABS.ls, ...nav("main", { mainPage: "gear" }) } }], ["advanced", { ...TABS, ls: { ...TABS.ls, ...nav("main", { mainPage: "advanced" }) } }],
    ...["magic", "visualiser", "export", "lab", "about"].map((mainPage): [string, Partial<Opts>] => [mainPage, { ...TABS, ls: { ...TABS.ls, ...nav("main", { mainPage }) } }])];
  for (const width of [1280, 1000, 800, 390]) for (const [label, o] of pages)
    if (width !== 390 || !["albums", "eq bands", "set by ear", "gear"].includes(label)) // the player's pages are checked from 800 px up
    await use(`(g) ${label} ${width}`, { ...o, width }, async (p) => {
      const r = await p.eval<{ doc: number; body: number; w: number; wide: string[] }>(`({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, w: innerWidth, wide: [...document.querySelectorAll("body *")].filter((e) => { const r = e.getBoundingClientRect(); return r.right > innerWidth + 1 && r.width > 0 && !e.closest("svg, .fly, .veil, [role=menu]"); }).slice(0, 3).map((e) => e.tagName + "." + e.className) })`);
      check(`(g) ${label} at ${width}: no horizontal overflow`, r.doc <= r.w && r.body <= r.w && !r.wide.length, `scrollWidth ${Math.max(r.doc, r.body)} of ${r.w}${r.wide.length ? ", wider: " + r.wide.join(" ") : ""}`);
      if (label === "set by ear" || label === "volume boost") {
        const s = await p.eval<{ text: number; inner: number; name: string; cut: boolean | null }[]>(`[...document.querySelectorAll("select")].filter((s) => s.getBoundingClientRect().width > 0 && s.selectedOptions[0]).map((s) => { const c = getComputedStyle(s), cv = document.createElement("canvas").getContext("2d"); cv.font = c.font; return { name: s.selectedOptions[0].text.slice(0, 40), text: cv.measureText(s.selectedOptions[0].text).width, inner: s.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight), cut: (() => { const b = s.querySelector(":scope > button"); const sc = b?.querySelector("selectedcontent"); return b && sc ? sc.scrollWidth > sc.clientWidth + 1 && getComputedStyle(sc).textOverflow === "ellipsis" && b.getBoundingClientRect().right <= s.getBoundingClientRect().right - parseFloat(c.paddingRight) + 1 : null; })() }; })`);
        for (const x of s) if (x.text > 120) check(`(g) ${label} at ${width}: select shows "${x.name}..." inside its box`, x.text <= x.inner || x.cut === true, `text ${x.text.toFixed(0)} px, room ${x.inner.toFixed(0)} px`);
      }
    });
  // (i) the equalizer's two switches, at a desk and on a phone; the magic finder's page; Loudness without the picture of loud
  for (const width of [1280, 390])
    await use(`(i) switches ${width}`, { ...TABS, width, ls: { ...TABS.ls, ...play, ...nav("main") } }, async (p) => {
      const sw = (l: string) => `[role=switch][aria-label^='${l}']`;
      const shape = await p.eval<{ h: number; y: number; word: string }[]>(`[...document.querySelectorAll(".sound .item .pair")].map((e) => ({ h: e.querySelector("[role=switch]").getBoundingClientRect().height, y: e.getBoundingClientRect().y, word: e.innerText.trim() }))`);
      check(`(i) ${width}: "EQ" and "By volume", side by side and 24 px high`, shape.map((x) => x.word).join() === "EQ,By volume" && shape.every((x) => x.h >= 24) && shape[0]!.y === shape[1]!.y, JSON.stringify(shape));
      check(`(i) ${width}: the boost has no switch of its own`, await p.eval<boolean>(`!document.querySelector(".sound .boost [role=switch]")`));
      const flags = async () => { const s = await saved(p); return `${s.fixedEnabled} ${s.volumeEqEnabled}`; };
      const from = await flags();
      await p.click(sw("EQ")); const eq = await flags();
      await p.click(sw("By volume")); const both = await flags();
      check(`(i) ${width}: each switches its own`, from === "false true" && eq === "true true" && both === "true false", `${from}; ${eq}; ${both}`);
      check(`(i) ${width}: the group sliders dim with "By volume" off`, await p.eval<boolean>(`[...document.querySelectorAll(".sound .boost [role=slider]")].map((e) => e.getAttribute("aria-disabled")).join() === "true,true"`));
      await p.click(".sound .item .row"); await sleep(300);
      check(`(i) ${width}: the row opens the bands`, await p.eval<boolean>(`!!__f("button", "Full equalizer")`));
    });
  await use("(j) magic finder", { ...TABS, ls: { ...TABS.ls, ...play, ...nav("main") } }, async (p) => {
    check("(j) no card on the Sound page, a row under Set by ear", await p.eval<boolean>(`!document.querySelector(".sound .finder") && [...document.querySelectorAll(".sound .list .row .t")].map((e) => e.textContent).join().includes("Set by ear,Magic finder")`));
    await row(p, "Magic finder");
    check("(j) its page, with all its steps", await p.eval<boolean>(`!!__f(".page-title", "Magic finder") && !!__f(".finder button", "Find my values") && !!__f(".finder button", "Use the volume now")`));
  });
  await use("(k) loudness page", { ...TABS, ls: { ...TABS.ls, ...play, ...nav("main", { mainPage: "gear" }) } }, async (p) => {
    check("(k) no picture of loud, no setting of it", await p.eval<boolean>(`!document.querySelector(".body [role=slider][aria-orientation=vertical]") && !__f(".body button", "Set") && !/of loud|Not set|your loud/i.test(document.body.innerText)`));
    check("(k) the helper is there, with why this loud, the preamp and the markers", await p.eval<boolean>(`["Helper", "Why this loud", "Headphones", "Limit and preamp", "Volume markers"].every((t) => [...document.querySelectorAll(".set-sec h3")].some((h) => h.textContent === t)) && !!document.querySelector('[data-need=helper]')`));
    check("(k) the player bar keeps its %, with a plain name", await p.eval<boolean>(`/^\\d+%$/.test(document.querySelector("footer .gain").textContent.trim()) && /^Loudness \\d+%$/.test(document.querySelector("footer .gain").getAttribute("aria-label"))`));
  });
  // (h) the hub and the guide
  const site = async (name: string, o: Partial<Opts>, wait: string, fn: (p: Page) => Promise<void>) => {
    if (only && !only.test(name)) return;
    let p: Page | null = null;
    try { p = await open(cdp, base, { ...HUB, ...o }); await p.until(wait, "the page"); await sleep(500); await fn(p); }
    catch (e) { check(name, false, `error: ${e instanceof Error ? e.message : e}`); }
    finally { if (p) { for (const e of new Set(p.errors)) check(`${name}: no app errors`, false, e.slice(0, 160)); await p.close(); } }
  };
  for (const width of [1280, 700, 420]) for (const path of ["/", "/start"])
    await site(`(h) ${path} ${width}`, { width, path }, path === "/" ? hubWait : `__f(".hear h1")`, async (p) => {
      const r = await p.eval<{ doc: number; w: number }>(`({ doc: document.documentElement.scrollWidth, w: innerWidth })`);
      check(`(h) ${path} at ${width}: no horizontal overflow`, r.doc <= r.w, `${r.doc} of ${r.w}`);
    });
  // (m) "All effects" off, saved by an older version: nothing is heard that was not, the room file included
  await site("(m) all effects were off", { path: "/seed", seed: true, ...TABS, settings: (s) => { s.eqEnabled = false; s.fixedEnabled = true; s.volumeEqEnabled = true; s.loudnessLab = { ...DEFAULT_LOUDNESS_LAB, mode: "hybrid" }; } }, `document.title === "seed"`, async (p) => {
    const store = (js: string) => `new Promise((res, rej) => { const r = indexedDB.open("dreepy"); r.onerror = () => rej(r.error); r.onsuccess = () => { const t = r.result.transaction("brir", "readwrite"), b = t.objectStore("brir"); const out = (${js})(b); t.oncomplete = () => { r.result.close(); res(out?.result ?? null); }; }; })`;
    await p.eval(store(`(b) => { b.put({ name: "room.wav", bytes: new ArrayBuffer(44) }, "file"); b.put({ enabled: true, gainDb: 0 }, "opts"); }`));
    await p.go("/settings/spatial"); await p.until(text("room.wav"), "the room file"); await sleep(1500);
    const now = (await lsGet(p, "dreepy:settings")) as Settings, opts = await p.eval<{ enabled: boolean }>(store(`(b) => b.get("opts")`));
    check("(m) the switches are off, not the sound back on", now.eqEnabled === true && !now.fixedEnabled && !now.volumeEqEnabled && now.loudnessLab?.mode === "off" && now.roomOff === undefined, JSON.stringify([now.eqEnabled, now.fixedEnabled, now.volumeEqEnabled, now.loudnessLab?.mode, now.roomOff]));
    check("(m) the room file is off", opts.enabled === false && await p.eval<boolean>(`document.querySelector("[role=switch][aria-label='Room file']").getAttribute("aria-checked") === "false"`));
    check("(m) no switch for all effects", !await p.eval<boolean>(text("All effects")));
  });
  // (n) one slider a group, on the Sound page too; a saved "Amount" is in them and nothing jumps
  await site("(n) group sliders", { ...TABS, path: "/player", seed: true, ls: { ...TABS.ls, ...play, ...nav("main") }, settings: (x) => { x.boostAmount = 0.5; } }, `__f(".sound .gain")`, async (p) => {
    const values = () => p.eval<string>(`[...document.querySelectorAll(".sound .boost .gain")].map((e) => e.querySelector("span").textContent + " " + e.querySelector("output").textContent).join()`);
    const g = structuredClone(DEFAULT_GROUPS).map((x) => ({ name: x.name, db: Math.max(...x.filters.map((f) => f.gainDb)) }));
    const half = await values();
    check("(n) a slider a group, showing what was heard at Amount 50%", g.every((x) => new RegExp(`${x.name} \\+${(x.db / 2).toFixed(1).slice(0, -2)}`).test(half)) && !await p.eval<boolean>(`!!document.querySelector('[aria-label="Boost amount"]')`), half);
    await p.eval(`document.querySelector('[aria-label="Bass boost"]').dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown", bubbles: true, cancelable: true }))`); await sleep(900);
    const now = await saved(p), big = (i: number) => Math.max(...now.groups[i]!.filters.map((f) => f.gainDb));
    check("(n) moving Bass changes Bass only, the others keep the sound", now.boostAmount === 1 && big(0) < g[0]!.db / 2 && Math.abs(big(1) - g[1]!.db / 2) < 0.051, `${big(0)} ${big(1)} ${now.boostAmount}`);
  });
  await site("(n) many groups", { ...TABS, path: "/player", seed: true, ls: { ...TABS.ls, ...play, ...nav("main") }, settings: (x) => { for (let i = 0; i < 5; i++) x.groups.push({ ...structuredClone(x.groups[0]!), id: `more${i}`, name: `More ${i}` }); } }, `__f(".sound .gain")`, async (p) => {
    check("(n) many groups: the card holds four", await p.eval<number>(`document.querySelectorAll(".sound .boost .gain").length`) === 4);
    await p.click(".sound .boost .more"); await sleep(400);
    check("(n) many groups: the rest are on the Volume boost page", await p.eval<number>(`document.querySelectorAll(".groups .grp").length`) === 7);
  });
  await site("(h) hub content", {}, hubWait, async (p) => {
    const hrefs = await p.eval<string[]>(`[...document.querySelectorAll(".page a")].map((a) => a.getAttribute("href"))`);
    check("(h) hub: leads to the player, the settings and the guide", ["/player", "/settings", "/docs", "/docs/better-binaural"].every((h) => hrefs.includes(h)), hrefs.join(" "));
    check("(h) hub: six boxes, and what Dreepy is for", await p.eval<boolean>(`document.querySelectorAll(".box").length === 6 && ${text("spatial audio and room files")}`));
    check("(h) hub: OpenJOC credit links the repository", hrefs.includes("https://github.com/chyinan/OpenJOC"));
  });
  await site("(h) hub, nothing connected", { sc: {}, ls: {} }, box("Helper", "Not running"), async (p) => {
    check("(h) hub: the extension shows as not connected", await p.eval<boolean>(box("Extension", "Not found")));
  });
  // (s) the first screen: who sees it by itself, and nothing is saved by trying it
  const first = `__f(".hear h1") && location.pathname === "/start"`;
  for (const path of ["/", "/player"])
    await site(`(s) somebody new at ${path}`, { sc: {}, path: "/docs", seed: false }, `__f(".doc h1")`, async (p) => {
      // the seeded values are taken away again, as in a browser that never had Dreepy
      await p.eval(`localStorage.clear()`); await p.go(path); await p.until(first, "the first screen");
      await p.until(`__f(".play") && !__f(".play").disabled`, "play"); await p.click(".play"); await p.until(`__f(".hear .play").textContent.includes("Stop sound")`, "playing");
      check(`(s) ${path}: nothing to drag, the picture moves by itself`, await p.eval<boolean>(`!document.querySelector(".hear input, .hear [role=slider]")`));
      const width = () => p.eval<string>(`document.querySelector(".hear .bar span").style.width`);
      const from = await width(); await sleep(2200);
      check(`(s) ${path}: the volume moves`, await width() !== from);
      await p.click("a.continue"); await p.until(`location.pathname === "/player" && ${text("No music yet.")}`, "the empty library");
      check(`(s) ${path}: the music player offers to add a folder`, await p.eval<boolean>(`!!__f("button", "Add Folders")`));
      check(`(s) ${path}: no settings saved by trying it`, await p.eval<boolean>(`localStorage.getItem("dreepy:settings") === null`));
      await p.go("/"); await p.until(`__f(".hub-grid")`, "the hub");
      check(`(s) ${path}: not shown a second time`, await p.eval<boolean>(`location.pathname === "/"`));
    });
  for (const key of ["dreepy.setUp", "dreepy:tour-done", "dreepy:settings"])
    await site(`(s) somebody with ${key}`, { sc: {}, seed: false, path: "/docs" }, `__f(".doc h1")`, async (p) => {
      await p.eval(`localStorage.clear(); localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(key === "dreepy:settings" ? "{}" : "1")})`);
      await p.go("/"); await p.until(`__f(".hub-grid")`, "the hub");
      check(`(s) with ${key}: the home page, not the first screen`, await p.eval<boolean>(`location.pathname === "/"`));
    });
  await site("(h) hub to guide and back, no reload", {}, hubWait, async (p) => {
    await p.eval(`window.__same = 1`);
    await p.click("header a", "Guide");
    await p.until(`location.pathname === "/docs" && __f(".doc h1")`, "the guide index");
    const idx = await p.eval<{ links: string[]; pages: number }>(`({ links: [...document.querySelectorAll(".doc a")].map((a) => a.getAttribute("href")), pages: document.querySelectorAll(".toc a").length })`);
    check("(h) guide index: links point into /docs", idx.links.length >= 8 && idx.links.every((h) => h!.startsWith("/docs/") || h!.startsWith("http")), idx.links.join(" "));
    check("(h) guide: a list of pages", idx.pages >= 9, String(idx.pages));
    await p.click(".doc a", "The helper and Whole computer");
    await p.until(`location.pathname === "/docs/helper" && __f(".doc h1")?.textContent.includes("helper")`, "the helper page");
    await p.until(`document.querySelector(".doc img")?.naturalWidth > 0`, "a screenshot");
    check("(h) guide: moved without a reload", await p.eval<boolean>(`window.__same === 1`));
    await p.eval(`history.back()`);
    await p.until(`location.pathname === "/docs" && __f(".doc h1")`, "back to the index");
    await p.click("a.btn", "Home");
    await p.until(`location.pathname === "/" && __f(".hub-grid")`, "the hub again");
    check("(h) guide: back to the hub without a reload", await p.eval<boolean>(`window.__same === 1`));
  });
  await site("(h) band slider", { ...eqPage("preview"), path: "/player", seed: true, settings: (x) => { x.groups[0]!.filters.push({ freq: 100, q: 1, gainDb: -3 }); } }, `__f(".sec-title", "Bands")`, async (p) => {
    const bass = async () => (await saved(p)).groups[0]!.filters.map((f: { gainDb: number }) => f.gainDb);
    const key = (k: string, n: number) => p.eval(`{ const e = document.querySelector('[aria-label="Bass boost"]'); for (let i = 0; i < ${n}; i++) e.dispatchEvent(new KeyboardEvent("keydown", { key: "${k}", bubbles: true, cancelable: true })); }`);
    const from = await bass();
    check("(h) band: the groups are on the page, with no Amount and no fold", await p.eval<boolean>(`!!document.querySelector(".groups .grp") && !document.querySelector(".groups")?.closest("details") && !__f("summary", "Fine-tune") && !document.querySelector('[aria-label="Boost amount"]')`));
    check("(h) band: closed cards have no filter boxes", await p.eval<boolean>(`!document.querySelector('[aria-label="Bass curve"]')`));
    await key("PageDown", 1); await sleep(900);
    const less = await bass();
    check("(h) band: the filters keep their share", less[0]! < from[0]! && Math.abs(less[1]! / less[0]! - from[1]! / from[0]!) < 0.02, `${from} to ${less}`);
    for (let i = 0; i < 3; i++) { await key("PageDown", 10); await sleep(100); }
    await sleep(900);
    check("(h) band: down to 0", (await bass()).every((v: number) => v === 0), String(await bass()));
    await key("PageUp", 5); await sleep(900);
    const back = await bass();
    check("(h) band: back up from 0 with the same share", Math.abs(back[0]! - 10) < 0.05 && Math.abs(back[1]! / back[0]! - from[1]! / from[0]!) < 0.02, String(back));
    await p.click('[aria-label="Edit Bass"]'); await sleep(200);
    check("(h) band: Edit shows the curve and the filters", await p.eval<boolean>(`!!document.querySelector('[aria-label="Bass curve"]') && !!document.querySelector('[aria-label="Bass filter 2 Q"]')`));
  });
  await site("(h) curve sliders", { ...eqPage("preview", { view: "volume" }), path: "/player", seed: true, settings: (x) => { x.groups[0]!.curve = "power"; x.groups[0]!.power = 1; delete x.groups[0]!.params; } }, `__f(".sec-title", "Bands")`, async (p) => {
    const bass = async () => { const g = (await saved(p)).groups[0]!; return { power: g.power, start: g.params?.outOffset ?? 0 }; };
    const graph = () => p.eval<string>(`[...document.querySelectorAll('svg[aria-label="Boost by volume"] path')].map((e) => e.getAttribute("d")).join()`);
    await p.click('[aria-label="Edit Bass"]'); await sleep(300);
    for (const [name, k] of [["Power", "power"], ["Start", "start"]] as const) {
      const sel = `[role=slider][aria-label="Bass ${name}"]`;
      const from = (await bass())[k], g0 = await graph();
      const [x, y] = await p.center(sel);
      const w = await p.eval<number>(`document.querySelector('${sel}').getBoundingClientRect().width`);
      await p.mouse("mouseMoved", x, y); await p.mouse("mousePressed", x, y); await p.mouse("mouseMoved", x + w * 0.3, y, true); await sleep(300);
      const g1 = await graph(); // still held
      await p.mouse("mouseReleased", x + w * 0.3, y);
      const dragged = (await bass())[k];
      check(`(h) curve: dragging ${name} changes the setting and the graph`, dragged > from && g0.length > 0 && g1 !== g0, `${from} to ${dragged}`);
      await p.eval(`document.querySelector('${sel}').dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }))`);
      const arrowed = (await bass())[k];
      check(`(h) curve: an arrow moves ${name} by one step, and the graph`, Math.abs(dragged - arrowed - 0.01) < 1e-6 && await graph() !== g1, `${dragged} to ${arrowed}`);
    }
  });
  await site("(h) better binaural page", { path: "/docs/better-binaural" }, `__f(".doc h1")`, async (p) => {
    const r = await p.eval<{ links: string[]; todo: boolean; listed: boolean }>(`({ links: [...document.querySelectorAll(".doc a")].map((a) => a.href), todo: document.querySelector(".doc").innerHTML.includes("TODO"), listed: [...document.querySelectorAll(".toc a")].some((a) => a.getAttribute("href") === "/docs/better-binaural") })`);
    check("(h) better binaural: links both projects", r.links.includes("https://github.com/computablee/apple-personalized-audio-to-sofa") && r.links.includes("https://dsp.kamikami.eu/"), r.links.join(" "));
    check("(h) better binaural: listed in the guide, no TODO shown", r.listed && !r.todo);
  });
  await site("(h) /settings, without the player", { path: "/settings" }, `${text("Listening on")}`, async (p) => {
    const r = await p.eval<{ path: string; home: string | null; player: string | null }>(`({ path: location.pathname,
      home: document.querySelector(".sound a.brand")?.getAttribute("href"), player: document.querySelector(".sound header a.btn")?.getAttribute("href") })`);
    check("(h) settings: the address follows the part shown", r.path === "/settings/sound", r.path);
    check("(h) settings: links back to the hub and the player", r.home === "/" && r.player === "/player", `${r.home} ${r.player}`);
    check("(h) settings: no side menu", await p.eval<boolean>(`!document.querySelector("nav[aria-label=Settings]")`));
    check("(h) settings: no player bar, no hub grid", await p.eval<boolean>(`!document.querySelector(".hub-grid") && !document.querySelector("footer")`));
    check("(h) settings: nothing plays", await p.eval<boolean>(`[...document.querySelectorAll("audio")].every((a) => a.paused)`));
    // the store starts here as in the player, so the extension gets the settings
    await row(p, "Loudness");
    await p.until(`location.pathname === "/settings/gear"`, "Loudness");
    check("(h) settings: the extension got the settings", await p.eval<boolean>(`window.__ext.some((m) => m.type === "settings")`));
  });
  // every old address opens the page it names
  for (const [path, at, title] of [["/settings/mode", "/settings/gear", "Sound / Loudness"], ["/settings/where", "/settings/gear", "Sound / Loudness"], ["/settings/gear", "/settings/gear", "Sound / Loudness"],
    ["/settings/peq", "/settings/peq", "Sound / Equalizer"], ["/settings/preview", "/settings/preview", "Advanced / Volume boost"], ["/settings/spatial", "/settings/spatial", "Sound / Spatial audio"], ["/settings/ear", "/settings/ear", "Sound / Set by ear"],
    ["/settings/magic", "/settings/magic", "Sound / Magic finder"], ["/settings/visualiser", "/settings/visualiser", "Sound / Visualiser"], ["/settings/export", "/settings/export", "Sound / Export and reset"],
    ["/settings/lab", "/settings/lab", "Sound / Loudness lab"], ["/settings/advanced", "/settings/advanced", "Sound / Advanced"], ["/settings/about", "/settings/about", "Advanced / About"]] as const)
    await site(`(h) ${path}`, { path }, `__f(".page-title")`, async (p) => {
      const r = await p.eval<{ path: string; title: string }>(`({ path: location.pathname, title: document.querySelector(".page-title").textContent.trim() })`);
      check(`(h) ${path} opens ${title}`, r.path === at && r.title === title, `${r.path} "${r.title}"`);
    });
  // (t) theatre mode
  const inTheatre = (p: Page) => p.eval<boolean>(`!!document.querySelector(".theatre")`);
  const press = async (p: Page, key: string, code: string, vk: number, modifiers = 0) => {
    for (const type of ["rawKeyDown", "keyUp"]) await p.cmd("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: vk, modifiers });
    await sleep(500);
  };
  const escape = (p: Page) => press(p, "Escape", "Escape", 27);
  const altT = (p: Page) => press(p, "t", "KeyT", 84, 1);
  const enter = async (p: Page) => { await p.click("footer [data-theatre]"); await sleep(700); };
  const view = (p: Page, label: string) => p.click(`.theatre header button[aria-label='${label}']`);
  const panes = (p: Page) => p.eval<string>(`[...document.querySelectorAll(".theatre .pane")].map((e) => e.classList[1]).join()`);
  // every button and slider of the player bar, but the one for theatre mode
  const others = (p: Page) => p.eval<string>(`[...document.querySelectorAll("footer button:not([data-theatre]), footer [role=slider]:not([aria-label='Player volume'])")].map((b) => { const r = b.getBoundingClientRect(); return Math.round(r.x) + ":" + Math.round(r.width); }).join()`);
  for (const [width, height] of [[1280, 800], [1000, 700], [800, 600], [390, 844]] as const)
    await site(`(t) theatre button at ${width}`, { path: "/player", seed: true, width, height, ...MUSIC, ls: { ...MUSIC.ls, ...play } }, `__f("footer .tx") && __f("footer [data-theatre]")`, async (p) => {
      const shown = await others(p);
      await p.eval(`document.querySelector("footer [data-theatre]").style.display = "none"`);
      const without = await others(p);
      await p.eval(`document.querySelector("footer [data-theatre]").style.display = ""`);
      check(`(t) ${width}: the theatre button moves no other button`, shown === without, `${shown} / ${without}`);
      check(`(t) ${width}: it all fits the player bar`, await p.eval<boolean>(`[...document.querySelectorAll("footer button")].every((b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }) && (() => { const g = document.querySelector("footer .gain"); return g.scrollWidth <= g.clientWidth; })()`));
      await enter(p);
      check(`(t) ${width}: nothing is wider or taller than the window`, await p.eval<boolean>(`(() => { const t = document.querySelector(".theatre"); return !!t && [...t.querySelectorAll("button, [role=slider]")].filter((e) => !e.closest(".pane")).every((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; }); })()`));
    });
  // (u) the output control in Advanced: off, a helper that is too old, Direct to DAC on, and bit-perfect's warning
  const advanced = (output: Sc["output"], ls: Record<string, string> = {}): Partial<Opts> => ({ ...MUSIC, sc: { ...READY, output }, ls: { ...MUSIC.ls, "dreepy.helperSeen": "1", ...play, ...nav("main", { mainPage: "advanced" }), ...ls } });
  const chosen = (p: Page) => p.eval<string>(`[...document.querySelectorAll("[role=group][aria-label=Output] button")].map((b) => b.textContent.trim() + (b.getAttribute("aria-pressed") === "true" ? "*" : "")).join()`);
  const has = (p: Page, t: string) => p.eval<boolean>(`document.body.innerText.includes(${JSON.stringify(t)})`);
  const direct = (p: Page) => p.click("[role=group][aria-label=Output] button", "Direct to DAC");
  await use("(u) output off", advanced("live"), async (p) => {
    check("(u) one control, off, first in Advanced", await chosen(p) === "Off*,Direct to DAC,Bit-perfect" && await p.eval<boolean>(`!document.querySelector("[role=switch][aria-label*='erfect']")`), await chosen(p));
    check("(u) off: the helper is not asked about the output", !(await calls(p)).some((c) => c.path === "/api/output"));
  });
  for (const [kind, output] of [["from before bit-perfect", undefined], ["without live sound", "files"], ["that does not keep the system volume", "novolume"]] as const)
    await use(`(u) a helper ${kind}`, advanced(output), async (p) => {
      await direct(p); await sleep(900);
      check(`(u) a helper ${kind}: Direct to DAC needs a newer one, and stays off`, await has(p, "Direct to DAC needs a newer helper.") && await chosen(p) === "Off*,Direct to DAC,Bit-perfect" && (await lsGet(p, "dreepy.output")) === null);
    });
  await use("(u) direct on", advanced("live"), async (p) => {
    await direct(p); await sleep(900);
    check("(u) Direct to DAC warns before it is on", await has(p, "Turn your DAC or amplifier down first") && await p.eval<boolean>(`!localStorage.getItem("dreepy.output")`));
    await p.click(".set-card .btn", "Turn on"); await sleep(4500);
    check("(u) on", await chosen(p) === "Off,Direct to DAC*,Bit-perfect" && await p.eval<boolean>(`localStorage.getItem("dreepy.output") === "direct" && localStorage.getItem("dreepy.bitperfect") === "0"`), await chosen(p));
    // (nothing listens on the helper's port here, so its live socket fails)
    check("(u) on without the helper's socket: it says so", await has(p, "The helper is not running"));
    await p.click("[role=group][aria-label=Output] button", "Off"); await sleep(900);
    check("(u) off again", await chosen(p) === "Off*,Direct to DAC,Bit-perfect");
  });
  await use("(u) warning", { ...advanced("live", { "dreepy.bitperfect": "1", "dreepy.quieter": "1" }) }, async (p) => {
    check("(u) who had bit-perfect on keeps it", await chosen(p) === "Off,Direct to DAC,Bit-perfect*", await chosen(p));
    // the demo songs have no files: the current one gets one, then the page starts again
    await p.eval(`(async () => {
      const root = await navigator.storage.getDirectory(), file = await root.getFileHandle("warn.wav", { create: true });
      const w = await file.createWritable(); await w.write(new Uint8Array(4096)); await w.close();
      const db = await new Promise((res) => { const r = indexedDB.open("dreepy"); r.onsuccess = () => res(r.result); });
      const tx = db.transaction(["folders", "tracks"], "readwrite"), store = tx.objectStore("tracks");
      tx.objectStore("folders").put({ id: 1, path: "Demo Music", handle: root });
      store.get(2).onsuccess = (e) => store.put({ ...e.target.result, path: "warn.wav", size: 4096, spatial: false, handle: file });
      await new Promise((res) => (tx.oncomplete = res)); db.close();
    })()`);
    await p.cmd("Page.reload"); await sleep(3000);
    await p.click("footer button[aria-label=Play]"); await sleep(2500);
    check("(u) a full-level song after quieter sound: paused, with a warning and a button", await p.eval<boolean>(`(() => { const d = document.querySelector("dialog"); return !!d && d.textContent.includes("Full volume ahead") && [...d.querySelectorAll("button")].map((b) => b.textContent).join() === "Cancel,Play"; })()`) && await p.eval<boolean>(`!!document.querySelector("footer button[aria-label=Play]")`));
  });
  await use("(t) theatre mode", { ...MUSIC, ls: { ...MUSIC.ls, ...play } }, async (p) => {
    const before = await others(p);
    await enter(p);
    check("(t) it opens over the player, with the focus in it", await inTheatre(p) && await p.eval<boolean>(`document.querySelector(".app").inert && document.querySelector(".theatre").contains(document.activeElement)`));
    check("(t) full screen", await p.eval<boolean>(`!!document.fullscreenElement`));
    check("(t) lyrics at first, no queue", await panes(p) === "lyrics", await panes(p));
    await escape(p);
    check("(t) Escape leaves it, and full screen", !await inTheatre(p) && await p.eval<boolean>(`!document.fullscreenElement && !document.querySelector(".app").inert`));
    check("(t) the player bar is as it was", await others(p) === before);
    await enter(p);
    await view(p, "Queue"); await view(p, "Lyrics");
    check("(t) the switches change the panels", await panes(p) === "queue", await panes(p));
    await p.eval(`history.back()`); await sleep(600);
    check("(t) Back leaves it", !await inTheatre(p) && await p.eval<boolean>(`location.pathname === "/player" && !!__f("main")`));
    check("(t) the player's own queue is untouched", await p.eval<boolean>(`!!document.querySelector("aside[aria-label=Queue] header, aside.panel[aria-label=Queue]")`));
    await altT(p);
    check("(t) Alt+T opens it, the switches remembered", await inTheatre(p) && await panes(p) === "queue", await panes(p));
    await p.eval(`document.exitFullscreen()`); await sleep(500);
    check("(t) leaving full screen leaves it", !await inTheatre(p));
    await enter(p);
    const level = () => p.eval<number>(`+document.querySelector("footer [aria-label='Player volume']").getAttribute("aria-valuenow")`);
    const was = await level();
    await p.eval(`document.querySelector(".theatre [aria-label='Player volume']").focus()`);
    await press(p, "PageDown", "PageDown", 34); await press(p, "PageDown", "PageDown", 34);
    check("(t) its volume is the player's", await level() < was, `${was} -> ${await level()}`);
    await altT(p);
    check("(t) Alt+T closes it", !await inTheatre(p));
    await enter(p);
    await p.click(".theatre .title"); await sleep(600);
    check("(t) the title leads to the album and leaves it", !await inTheatre(p) && await p.eval<boolean>(`!!__f("main h1", "Low Tide Letters")`));
    await p.eval(`(() => { const e = document.querySelector("footer .left"), r = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.x + 60, clientY: r.y + 10 })); })()`); await sleep(300);
    await p.click("[role=menuitem]", "Theatre mode"); await sleep(600);
    check("(t) the song's menu opens it", await inTheatre(p));
    await escape(p);
    await p.click("footer [aria-label='Sound settings']"); await sleep(600);
    await altT(p);
    const over = await inTheatre(p);
    await escape(p);
    const back = await p.eval<boolean>(`!!document.querySelector(".app .tabpage")`);
    check("(t) over the settings, and back to them", over && !await inTheatre(p) && back, `over=${over} open=${await inTheatre(p)} page=${back}`);
  });
  await use("(t) nothing playing", { ...MUSIC, ls: { ...MUSIC.ls } }, async (p) => {
    await altT(p);
    check("(t) nothing playing: the name, a note for a cover, no star", await p.eval<boolean>(`(() => { const t = document.querySelector(".theatre"); return t.querySelector(".title").textContent === "Dreepy" && !!t.querySelector(".art .icon") && !t.querySelector(".like"); })()`));
  });
  await site("(t) a long title on a phone", { path: "/player", seed: true, width: 320, height: 568, ...MUSIC, ls: { ...MUSIC.ls, "dreepy.playback": { ...play["dreepy.playback"], ids: [9], index: 0 } } }, `__f("footer .tx")`, async (p) => {
    await altT(p);
    check("(t) a long title is cut, not wider than the window", await p.eval<boolean>(`(() => { const t = document.querySelector(".theatre .title"); return t.textContent.length > 80 && t.scrollWidth > t.clientWidth && t.getBoundingClientRect().right <= innerWidth; })()`));
  });

  await site("(h) lyrics", { path: "/player", seed: true, ...MUSIC, ls: { ...MUSIC.ls, ...play, "sev-ui": { queueOpen: false, lyricsOpen: true, lyricsWeb: true } } }, `__f("button.line.now")`, async (p) => {
    check("(h) lyrics: the line at 1:23 is lit", await p.eval<boolean>(`__f("button.line.now").textContent === "Paper boats on silver rain"`));
    await p.click("button.line", "Take the long way home again");
    await sleep(400);
    check("(h) lyrics: a click on a line goes there", await p.eval<boolean>(`__f("button.line.now").textContent === "Take the long way home again" && document.querySelector("footer").innerText.includes("1:32")`));
    await p.click("[aria-label='Queue']");
    await sleep(200);
    check("(h) lyrics: the queue takes their place", await p.eval<boolean>(`!document.querySelector("aside[aria-label=Lyrics]")`));
  });
  await site("(h) the player on a phone", { path: "/player", seed: true, width: 400, height: 800, ...MUSIC, ls: { ...MUSIC.ls, ...play } }, `__f("footer")`, async (p) => {
    const on = (js: string) => p.eval<boolean>(js), click = async (label: string) => { await p.click(`button[aria-label='${label}']`); await sleep(250); };
    check("(h) phone: everything fits, the library shows and not the queue", await on(`document.documentElement.scrollWidth <= innerWidth && !!document.querySelector("main") && !document.querySelector("aside") && [...document.querySelectorAll("footer button")].every((b) => b.getBoundingClientRect().right <= innerWidth)`));
    await click("Menu");
    check("(h) phone: the menu opens the library list", await on(`!!document.querySelector(".drawer nav")`));
    await p.click(".drawer button", "Tracks");
    await sleep(250);
    check("(h) phone: a choice closes it", await on(`!document.querySelector(".drawer") && !!__f("main h1", "Tracks")`));
    await click("Queue");
    check("(h) phone: the queue takes the main area", await on(`!document.querySelector("main") && document.querySelector("aside").getBoundingClientRect().width > 380`));
    await click("Queue");
    check("(h) phone: and gives it back", await on(`!!document.querySelector("main") && !document.querySelector("aside")`));
  });
  await site("(h) deep link into a guide page", { path: "/docs/spatial-audio" }, `__f(".doc h1")`, async (p) => {
    check("(h) deep link: the page is the one asked for", await p.eval<boolean>(`!!__f(".doc h1")?.textContent.includes("Spatial audio") && [...document.querySelectorAll(".doc a")].some((a) => a.href === "https://github.com/chyinan/OpenJOC" && a.target === "_blank" && /noopener/.test(a.rel))`));
  });
  await site("(h) unknown guide page", { path: "/docs/nope" }, `${text("Page not found")}`, async () => check("(h) unknown guide page says so", true));
  await site("(h) the player at /player", { path: "/player", seed: true, ...TABS }, `__f("footer")`, async (p) => {
    check("(h) player: the app is at /player and the hub is not shown", await p.eval<boolean>(`location.pathname === "/player" && !document.querySelector(".hub-grid") && !!__f(".panel")`));
    check("(h) the guide is not loaded for the player", await p.eval<boolean>(`!performance.getEntriesByType("resource").some((e) => /docs-data/.test(e.name))`));
  });
  // (p) outside the player's place there is no player, and "Music player" switches back to it
  await site("(p) /player in the browser place", { path: "/player", seed: true, sc: READY, ls: { "dreepy.mode": "\"tabs\"", "dreepy.helperSeen": "1" } }, `location.pathname === "/settings/sound"`, async (p) => {
    check("(p) browser: the settings show, without a player", await p.eval<boolean>(`!document.querySelector("footer")`));
    await p.click(".sound .row", "Set by ear"); await sleep(400);
    check("(p) browser: Set by ear says what it needs", await p.eval<boolean>(text("Needs the music player")));
    await p.click("button", "Music player");
    await p.until(`location.pathname === "/player" && __f("footer") && __f(".ear")`, "Set by ear in the player");
    check("(p) its button switches back and opens Set by ear", (await lsGet(p, "dreepy.place")) === "player");
  });
  // leaving the whole computer turns it off at the helper before the player opens, from the settings and from the home page
  const computer = { seed: true, sc: COMPUTER, ls: { "dreepy.mode": "\"computer\"", "dreepy.helperSeen": "1" } };
  for (const [from, path, wait, sel, label] of [["settings", "/settings", `${text("Listening on")}`, ".sound header a.btn", "Music"], ["home page", "/", hubWait, ".box a[href='/player']", "Open"]] as const)
    await site(`(p) "Music player" from the ${from}`, { ...computer, path }, wait, async (p) => {
      // the page is left at once, so what it sent is kept for the next one
      await p.eval(`addEventListener("pagehide", () => sessionStorage.setItem("sent", JSON.stringify(window.__calls)))`);
      await p.click(sel, label);
      await p.until(`sessionStorage.getItem("sent")`, "the player");
      const off = await p.eval<number>(`JSON.parse(sessionStorage.getItem("sent")).filter((c) => c.method === "PUT" && c.path === "/api/global" && c.body?.enabled === false).length`);
      check(`(p) ${from}: Whole computer is turned off first`, off === 1, `${off} times`);
    });
  return bad;
}

if (import.meta.main) await main();
