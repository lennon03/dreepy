// `bun run build:android && bun scripts/e2e-android.ts [shotsDir]`
// Drives the Android app's web bundle (dist/android) in Chromium at a phone's size with touch: the native plugins (Folders,
// MediaControls, PhoneVolume, UsbOutput with its DAC) are faked, and the library is made by ffmpeg (silent FLAC files with tags and covers, kept in the temp folder).
// Gestures are real touch events. Prints PASS / FAIL and every console error; with shotsDir it saves a screenshot of each screen.
// Needs `playwright`, Chromium (BROWSER=<path>) and ffmpeg. Nothing is played aloud (--mute-audio, and the files are silent).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakeScan } from "./fake-scan";

const ROOT = join(import.meta.dir, ".."), APP = join(ROOT, "dist", "android");
const [shots = null] = process.argv.slice(2);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const req = createRequire(import.meta.url);
let chromium: any;
for (const p of [undefined, "/opt/node-tools/node_modules", "/opt/node22/lib/node_modules"]) { try { chromium = req(p ? req.resolve("playwright", { paths: [p] }) : "playwright").chromium; break; } catch {} }
if (!chromium) throw new Error("playwright is not installed");
if (!existsSync(join(APP, "app.js"))) throw new Error("run `bun run build:android` first");
if (shots) mkdirSync(shots, { recursive: true });

// ---------- the invented library ----------
const ARTISTS = ["Velvet Harbour", "Moonlit Cartographers", "Orla Quint", "Static Meadow", "The Brass Orchard", "Lumen & Fern", "Nine Tangerines", "Paper Lantern Choir", "Echo Vale", "Ivory Tidemark", "Kestrel Low", "Amber Signals"];
const WORDS = ["Salt", "Lantern", "Harbour", "Glass", "Meadow", "Copper", "Moth", "Citrus", "Quiet", "North", "Ember", "Tide", "Paper", "Signal", "Orchard", "Winter", "Field", "Compass", "Dawn", "Static"];
const ALBUMS = 30, PER = 8, LIB = join(tmpdir(), "dreepy-android-lib-2");
const rnd = (n: number) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };
const pick = (n: number) => WORDS[Math.floor(rnd(n) * WORDS.length)]!;
const hex = (h: number, s: number, l: number) => { const f = (n: number) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0"); }; return `0x${f(0)}${f(8)}${f(4)}`; };
const ffmpeg = (...args: string[]) => execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...args]);
function makeLibrary() {
  if (existsSync(join(LIB, "done"))) return;
  console.log("making the library...");
  for (let a = 0; a < ALBUMS; a++) {
    const artist = ARTISTS[a % ARTISTS.length]!, album = `${pick(a * 3 + 1)} ${pick(a * 3 + 2)} ${a % 2 ? "Letters" : "Hours"}`;
    const dir = join(LIB, "songs", `${artist} - ${album}`);
    mkdirSync(dir, { recursive: true });
    const hue = (a * 47) % 360, cover = join(LIB, `cover${a}.jpg`);
    const box = (i: number) => `drawbox=x=${Math.round(rnd(a * 11 + i) * 360)}:y=${Math.round(rnd(a * 13 + i) * 360)}:w=${80 + Math.round(rnd(a * 17 + i) * 200)}:h=${a % 3 ? 80 + Math.round(rnd(a + i) * 200) : 24}:color=${hex(hue + i * 40, 0.6, 0.65)}@0.55:t=fill`;
    ffmpeg("-f", "lavfi", "-i", `gradients=s=512x512:c0=${hex(hue, 0.55, 0.2)}:c1=${hex(hue + 60, 0.65, 0.5)}:x0=0:y0=0:x1=511:y1=511:d=1`, "-vf", [1, 2, 3, 4].map(box).join(","), "-frames:v", "1", "-q:v", "3", cover);
    for (let i = 0; i < PER; i++) {
      const n = a * PER + i;
      const title = n === 3 ? "A Very Long Title That Keeps Going Until It Has To Be Cut Short (Extended Studio Mix)" : `${pick(n * 7 + 3)} ${pick(n * 7 + 4)}`;
      const tags = { title, artist, album_artist: artist, album, track: String(i + 1), date: String(2008 + (a % 16)), REPLAYGAIN_TRACK_GAIN: "-3.0 dB", REPLAYGAIN_TRACK_PEAK: "0.9" };
      ffmpeg("-f", "lavfi", "-i", "anullsrc=r=8000:cl=stereo", "-i", cover, "-t", String(150 + Math.floor(rnd(n) * 150)), "-map", "0", "-map", "1", "-c:a", "flac", "-c:v", "copy", "-disposition:v", "attached_pic",
        ...Object.entries(tags).flatMap(([k, v]) => ["-metadata", `${k}=${v}`]), join(dir, `${String(i + 1).padStart(2, "0")}.flac`));
    }
    execFileSync("sh", ["-c", `printf '[00:00.00]Salt on the window\\n[00:04.00]Lanterns down the pier\\n[00:08.00]Every tide is turning\\n[00:12.00]Take me out of here\\n[00:16.00]Hold the line, hold the night\\n[00:20.00]Let the radio play low\\n' > "$0"`, join(dir, "01.lrc")]);
  }
  // one Atmos song, so the Spatial mark, the view and the Isolation tab show
  const atmos = join(LIB, "songs", "Atmos Room");
  mkdirSync(atmos, { recursive: true });
  const unit = readFileSync(join(ROOT, "shared", "fixtures", "openjoc", "joc.lifecycle.ec3"));
  Bun.write(join(atmos, "Atmos Lifecycle.ec3"), Buffer.concat(Array.from({ length: 24 }, () => unit)));
  Bun.write(join(LIB, "done"), "");
}
makeLibrary();
// full-scale noise, both channels their own, for the Pure check: any change to a sample shows. Served in place of the songs while asked for.
const NOISE = { 16: { rate: 44100, file: join(LIB, "noise16.flac") }, 24: { rate: 96000, file: join(LIB, "noise24.flac") } } as const;
for (const [bits, n] of Object.entries(NOISE)) if (!existsSync(n.file)) ffmpeg("-f", "lavfi", "-i", `aevalsrc=random(0)*2-1|random(1)*2-1:s=${n.rate}:d=30`, "-c:a", "flac", ...(bits === "16" ? ["-sample_fmt", "s16"] : ["-sample_fmt", "s32", "-bits_per_raw_sample", "24"]), n.file);
let noise: 16 | 24 | null = null;
const classes = mkdtempSync(join(tmpdir(), "dreepy-convert-"));
execFileSync("javac", ["-d", classes, join(ROOT, "android/app/src/main/java/app/dreepy/player/usb/Pcm.java"), join(ROOT, "android/usb-harness/Convert.java")]);
const scan = fakeScan(join(LIB, "songs"));

// ---------- the app, served as Capacitor serves it, and the library behind the fake plugin ----------
const server = Bun.serve({
  port: 0, hostname: "127.0.0.1",
  async fetch(r) {
    const p = decodeURIComponent(new URL(r.url).pathname);
    if (p === "/_dreepy_cover") return scan.cover(new URL(r.url));
    if (p.startsWith("/_file/")) {
      const f = Bun.file(noise && p.endsWith(".flac") ? NOISE[noise].file : join(LIB, "songs", p.slice("/_file/".length)));
      const m = r.headers.get("range")?.match(/bytes=(\d+)-(\d*)/);
      if (!m) return new Response(f);
      const from = Number(m[1]), to = Math.min(f.size, m[2] ? Number(m[2]) + 1 : f.size);
      return new Response(f.slice(from, to), { status: 206, headers: { "content-range": `bytes ${from}-${to - 1}/${f.size}`, "accept-ranges": "bytes" } });
    }
    const f = Bun.file(join(APP, p === "/" || !/\.\w+$/.test(p) ? "index.html" : p.slice(1)));
    return (await f.exists()) ? new Response(f, { headers: { "cache-control": "no-store" } }) : new Response("not found", { status: 404 });
  },
});
const listing = (id: string) => {
  const dir = join(LIB, "songs", id);
  return readdirSync(dir).map((name) => {
    const s = statSync(join(dir, name)), rel = id ? `${id}/${name}` : name;
    return { id: rel, uri: rel, name, dir: s.isDirectory(), size: s.size, mtime: Math.round(s.mtimeMs), mime: name.endsWith(".flac") ? "audio/flac" : "" };
  });
};

/** Runs in the page before its scripts: Capacitor's native bridge, with the two plugins of the app. */
function bridge() {
  const w = window as any;
  w.__media = [];
  w.__phone = { available: true, db: -20, scalar: 0.4, muted: false, minDb: -58, maxDb: 0 };
  const methods = (names: string[]) => [...names.map((name) => ({ name, rtype: "promise" })), { name: "addListener", rtype: "callback" }, { name: "removeListener", rtype: "promise" }];
  w.androidBridge = {};
  // every audio context the page makes, to see its rate and whether it is held
  w.__ctxs = [];
  w.AudioContext = class extends AudioContext { constructor(o?: AudioContextOptions) { super(o); w.__ctxs.push(Object.assign(this, { asked: o?.sampleRate })); } };
  // UsbOutput: a DAC that takes `speed` seconds of sound a second, and Android's answers about it
  const usb = (w.__usb = { dacs: [{ name: "Test DAC", formats: [{ rate: 8000, bits: 16 }, { rate: 8000, bits: 32 }] }] as any[], calls: [] as any[], commands: [] as string[], frames: 0, loud: false, queued: 0, speed: 1, rate: 0, playing: false, started: false, wake: -1, on: {} as Record<string, any> });
  const answer = (data: string) => w.dreepyPcm.onmessage?.({ data });
  w.dreepyPcm = {
    onmessage: null,
    postMessage(d: ArrayBuffer | string) {
      if (!usb.rate) return;
      if (typeof d === "string") {
        usb.commands.push(d);
        if (d === "play") usb.playing = true;
        if (d === "pause") usb.playing = false;
        if (d === "flush") { usb.queued = 0; usb.started = false; }
        if (d === "drain") usb.started = true;
        if (d.startsWith("wake:")) usb.wake = Number(d.slice(5));
        return;
      }
      const samples = new Float32Array(d);
      (usb as any).kept?.push(samples.slice());
      usb.frames += samples.length / 2;
      usb.loud ||= samples.some((v) => v !== 0);
      usb.queued += samples.length / 2;
      setTimeout(() => answer(`q:${Math.round(usb.queued)}`));
    },
  };
  setInterval(() => {
    usb.started ||= usb.queued >= usb.rate * 0.4;
    if (usb.playing && usb.started) usb.queued = Math.max(0, usb.queued - usb.rate * 0.05 * usb.speed);
    if (usb.wake >= 0 && usb.queued <= usb.wake) { usb.wake = -1; answer(`low:${Math.round(usb.queued)}`); }
  }, 50);
  let open: any = null;
  // a volume key: native moves the DAC and says so
  (usb as any).key = (db: number) => { open.volume.db = db; usb.on.volume?.({}); };
  const usbCall = (method: string, o: any) => {
    usb.calls.push({ method, ...o });
    if (method === "devices") return { sdk: 34, devices: usb.dacs };
    if (method === "close") { open = null; usb.rate = 0; return {}; }
    // Dreepy's own driver (dac.driver: the rates it has): Android's permission, then the DAC's own volume
    if (method === "permit") { const d = usb.dacs.find((x) => x.driver); if (d && !d.allowed) { d.allowed = true; setTimeout(() => usb.on.devices({})); } return {}; }
    if (method === "volume") { if (open?.volume) open.volume.db = o.db; return structuredClone(open ?? {}); }
    if (method === "status") return structuredClone(open ?? { open: false, sdk: 34 });
    const dac = usb.dacs.find((d) => !o.device || d.name === o.device);
    if (!dac) return { ok: false, reason: "No USB DAC is connected" };
    const mixed = o.route !== "usb" && dac.formats.some((f: any) => f.rate === o.rate);
    if (!mixed && (o.route === "mixer" || !dac.driver?.includes(o.rate))) return { ok: false, reason: `${dac.name} does not take ${o.rate / 1000} kHz` };
    if (!mixed && !dac.allowed) return { ok: false, needsPermission: true, reason: `Dreepy's own USB driver needs your permission to use ${dac.name}` };
    usb.rate = o.rate; usb.queued = 0; usb.playing = usb.started = false; usb.wake = -1;
    open = { open: true, sdk: 34, device: dac.name, routed: dac.name, rate: o.rate, bits: 32, sourceBits: o.sourceBits, trackRate: o.rate, trackEncoding: 22, accepted: `bit-perfect, ${o.rate} Hz, encoding 22`, bitPerfect: true, underruns: 0, starved: 0, dropped: 0, written: 0, queued: 0 };
    if (!mixed) open = { open: true, sdk: 34, route: "usb", device: dac.name, rate: o.rate, bits: 24, sourceBits: o.sourceBits, confirmed: true, rateRead: true, transfers: 100, errors: 0, underruns: 0, starved: 0, dropped: 0, written: 0, queued: 0, volume: dac.noVolume ? undefined : { db: -20, min: -64, max: 0 } };
    return { ...open, ok: true };
  };
  w.Capacitor = {
    PluginHeaders: [{ name: "Folders", methods: methods(["pick", "list", "check", "release"]) }, { name: "MediaScan", methods: methods(["tags", "wave", "stats"]) }, { name: "MediaControls", methods: methods(["update", "artwork", "theatre"]) }, { name: "PhoneVolume", methods: methods(["read"]) }, { name: "UsbOutput", methods: methods(["devices", "open", "close", "status", "permit", "volume"]) }],
    convertFileSrc: (uri: string) => "/_file/" + uri.split("/").map(encodeURIComponent).join("/"),
    async nativePromise(plugin: string, method: string, o: any) {
      if (plugin === "MediaScan") return method === "tags" ? await w.__tags(o.files) : method === "stats" ? { made: 1, none: 0, ms: 5 } : {};
      if (plugin === "Folders") {
        if (method === "pick") return { tree: "tree", id: "", name: "Music" };
        if (method === "list") return { entries: await w.__list(o.id) };
        if (method === "check") return { granted: true };
        return {};
      }
      if (plugin === "PhoneVolume") return w.__phone;
      if (plugin === "UsbOutput") return usbCall(method, o);
      w.__media.push({ method, ...o });
      return {};
    },
    nativeCallback(p: string, _m: string, o: any, cb: (e: unknown) => void) { if (p === "PhoneVolume") w.__volume = cb; else if (p === "UsbOutput") usb.on[o.eventName] = cb; else w.__action = cb; return Promise.resolve("1"); },
  };
}

const exe = process.env.BROWSER ?? ["/usr/bin/google-chrome", "/opt/pw-browsers/chromium"].find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath: exe, args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required", "--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, // the WebView's own, which the pages read (core/mobile.ts)
  userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36" });
const page = await ctx.newPage();
const errors: string[] = [];
page.on("pageerror", (e: Error) => errors.push("pageerror: " + e.message));
page.on("console", (m: any) => { if (m.type() === "error" || m.type() === "warning") errors.push(`${m.type()}: ${m.text()}`); });
page.on("requestfailed", (r: any) => { if (!r.url().includes("/_file/")) errors.push(`request failed: ${r.url()}`); });
page.on("response", (r: any) => { if (r.status() >= 400) errors.push(`${r.status()}: ${r.url()}`); });
const spatial: any[] = [];
page.on("response", (r: any) => { if (r.url().includes("/spatial/")) spatial.push(r); });
await page.exposeFunction("__list", listing);
await page.exposeFunction("__tags", (files: { uri: string }[]) => scan.tags(files));
await page.addInitScript(bridge);
const cdp = await ctx.newCDPSession(page);

// ---------- touch ----------
const touch = (type: string, x?: number, y?: number) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x === undefined ? [] : [{ x, y }] });
/** A finger goes from one point to another; `hold` leaves it down there. */
async function swipe(x1: number, y1: number, x2: number, y2: number, { steps = 12, ms = 16, hold = false } = {}) {
  await touch("touchStart", x1, y1);
  for (let i = 1; i <= steps; i++) { await sleep(ms); await touch("touchMove", x1 + ((x2 - x1) * i) / steps, y1 + ((y2 - y1) * i) / steps); }
  if (!hold) await touch("touchEnd");
}
const lift = () => touch("touchEnd");
/** Holding a finger: Android's WebView then sends "contextmenu" (the app relies on that); desktop Chromium does not, so it is sent here. */
async function longPress(x: number, y: number) {
  await touch("touchStart", x, y);
  await sleep(600);
  await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x, clientY: y })), [x, y]);
  await touch("touchCancel");
}
const centre = async (sel: string) => { const b = (await page.locator(sel).first().boundingBox())!; return { ...b, x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
const tap = async (sel: string) => { const c = await centre(sel); await page.touchscreen.tap(c.x, c.y); };
const button = (name: string) => `button[aria-label="${name}"]`;
const still = () => sleep(700);
const VIEW_ROWS = "All songs,Folders,Folder hierarchy,Albums,Artists,Album artists,Genres,Years,Composers,Playlists,Liked,Queue,Most played,Recently played,Recently added,Long";

let failed = 0;
const check = (ok: boolean, what: string, extra: unknown = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${what}${extra === "" ? "" : "  " + extra}`); if (!ok) failed++; };
const shot = async (name: string) => { if (shots) await page.screenshot({ path: join(shots, name + ".png") }); };
const visible = (sel: string) => page.locator(sel).first().isVisible();
const now = () => page.evaluate(() => getComputedStyle(document.querySelector(".shell > .now")!).visibility === "visible" && !document.querySelector<HTMLElement>(".shell > .now")!.inert);
const back = () => page.evaluate(() => (window as any).dreepyBack() as boolean);
/** A row of the Sound page, then rows of the pages under it. */
const openRow = async (...names: string[]) => {
  for (const name of names) {
    const row = page.locator(".page .list button.row, .page .set-row.link").filter({ hasText: name }).first();
    await row.evaluate((e: Element) => e.scrollIntoView({ block: "nearest" }));
    await row.tap();
    await still(); await sleep(600);
  }
};
/** From the library: the Sound page (the overflow menu's Settings), and on to a page. */
const openSettings = async (...names: string[]) => {
  await tap(`.library .screen ${button("More")}`);
  await still();
  await page.getByRole("menuitem", { name: "Settings" }).tap();
  await still(); await sleep(500);
  await openRow(...names);
};
/** To one of the library's lists, from wherever in the library. */
const openList = async (name: "Songs" | "Albums" | "Album artists" | "Playlists" | null) => {
  for (let i = 0; i < 4 && (await page.locator(".library .screen .back").count()); i++) { await tap(".library .screen .back"); await still(); }
  if (name) { await page.locator(".library .view-row").filter({ hasText: new RegExp(`^\\s*${name === "Songs" ? "All songs" : name}\\s*$`) }).tap(); await still(); }
};
/** Now Playing's ⋯ menu, or its sound output menu: one of the entries. */
const nowMenu = async (which: "More" | "Sound output", item: string) => {
  await tap(`.now ${button(which)}`);
  await still();
  await page.getByRole("menuitem", { name: item }).tap();
  await still(); await sleep(600);
};
/** Now Playing lies over the tab bar: shut it to reach the bar. */
const collapse = async () => { if (await now()) { await tap(`.now ${button("Collapse")}`); await still(); } };
/** Back, step by step, until no page lies over the library (or over Now Playing). */
const leave = async () => { for (let i = 0; i < 5 && (await page.locator(".shell .stack > .page").count()); i++) { await back(); await still(); } };
const nowY = () => page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector(".shell > .now")!).transform).m42);

try {
  await page.goto(`http://127.0.0.1:${server.port}/`);
  await page.getByText("No music yet.").waitFor();
  await shot("00-empty");
  await page.getByRole("button", { name: "Add Folders" }).tap();
  await page.locator(".page").getByRole("button", { name: /Add Folder/i }).first().tap();
  await page.waitForFunction(() => /241 tracks|241 songs/.test(document.body.innerText), null, { timeout: 120000 }).catch(() => {});
  await sleep(1500);
  await shot("01-settings-library");
  check(await page.evaluate(() => (window as any).dreepyBack()), "Back leaves the library settings");
  await still();
  check(!(await visible(".page")), "for the library");
  await shot("01b-library");
  check((await page.locator(".library .view-row").allInnerTexts()).join() === VIEW_ROWS, "the library's front page: a row for each view");
  check((await page.evaluate(() => getComputedStyle(document.querySelector(".library .screen")!).backgroundColor)) === "rgb(0, 0, 0)", "on black");
  await openList("Songs");
  await page.locator("section[aria-label=Songs] .row").first().waitFor();
  await sleep(2500); // covers
  await shot("02-library-tracks");
  const rows = await page.locator("section[aria-label=Songs] .row").count();
  check(rows > 5 && rows < 40, "the track list is virtualised", `${rows} rows in the page`);

  // the other lists, and back to the front page
  check((await page.evaluate(() => (window as any).dreepyBack())) && (await sleep(700), (await page.locator(".library .view-row").count()) === 16), "Back from a list returns to the front page");
  await openList("Albums");
  await sleep(1500);
  await shot("03-library-albums");
  await openList("Album artists");
  await sleep(1000);
  await shot("04-library-artists");
  await openList("Playlists");
  await page.getByRole("button", { name: "New Playlist" }).tap();
  await page.locator("input[aria-label='Playlist name']").fill("Evening drive");
  await page.getByRole("button", { name: "Create" }).tap();
  await still();
  check(await visible(".page h1"), "a new playlist opens as a page");
  await shot("05-playlist");
  await tap(".page " + button("Back"));
  await still();
  await shot("05-library-playlists");
  await openList("Songs");

  // the letters of a list sorted by name, and the handle of one that is not
  const scrolled = () => page.evaluate(() => (document.querySelector("section[aria-label=Songs] .view") as HTMLElement).scrollTop);
  const sortBy = async (name: string) => { await tap(button("Sort")); await still(); await page.getByRole("menuitem", { name, exact: true }).tap(); await still(); };
  const songRows = () => page.locator("section[aria-label=Songs] .row .t").allInnerTexts();
  await sortBy("Title");
  const byTitle = await songRows();
  check(byTitle.every((t, i) => !i || byTitle[i - 1]!.localeCompare(t, undefined, { sensitivity: "base", numeric: true }) <= 0), "sorted by title", byTitle.slice(0, 3).join(" | "));
  await sortBy("Descending");
  check((await songRows())[0]! > byTitle[0]!, "and the other way round");
  await sortBy("Ascending");
  const strip = await centre("section[aria-label=Songs] .letters");
  await swipe(strip.x, strip.y - strip.height / 2 + 4, strip.x, strip.y + strip.height / 2 - 4, { steps: 12, hold: true });
  await sleep(300);
  await shot("lib-az-slider");
  const bubble = await page.locator("section[aria-label=Songs] .bubble").innerText().catch(() => "");
  check((await scrolled()) > 3000 && /^\p{Lu}$/u.test(bubble), "the letter slider runs through the list and says where", `${bubble} at ${await scrolled()}`);
  await lift();
  check(!(await visible("section[aria-label=Songs] .bubble")), "the letter goes when the finger does");
  await page.evaluate(() => (document.querySelector("section[aria-label=Songs] .view")!.scrollTop = 0));
  await sortBy("Length");
  await swipe(200, 600, 200, 300, { steps: 5 });
  await sleep(150);
  const thumb = await centre("section[aria-label=Songs] .fast > .thumb");
  await swipe(thumb.x, thumb.y, thumb.x, 520, { steps: 10, hold: true });
  await sleep(400);
  check((await scrolled()) > 3000, "the handle runs through a list sorted by length");
  await lift();
  await sortBy("Album artist");
  await page.evaluate(() => (document.querySelector("section[aria-label=Songs] .view")!.scrollTop = 0));
  await still();

  // the five densities: by the menu, and by pinching
  const density = () => page.locator("section[aria-label=Songs] .zoom").getAttribute("data-level").then(Number);
  const viewAs = async (name: string) => { await tap(button("View")); await still(); await page.getByRole("menuitem", { name, exact: true }).tap(); await still(); };
  for (const [i, name] of ["Large covers", "Covers and names", "List", "Text only", "Two columns"].entries()) {
    await viewAs(name);
    await sleep(900);
    await shot(`lib-zoom-${i}`);
    const cells = await page.locator("section[aria-label=Songs] .cell").count();
    check((await density()) === i && cells > 3 && cells < 80, `density ${i}: ${name}`, `${cells} cells`);
  }
  check((await page.evaluate(() => JSON.parse(localStorage.getItem("dreepy.shell")!).zoom.tracks)) === 4, "the density is remembered for the list");
  const two = (x: number, d: number) => [{ x: x - d, y: 450, id: 1 }, { x: x + d, y: 450, id: 2 }];
  const fingers = (type: string, points: object[]) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points } as any);
  const pinch = async (from: number, to: number, hold = false) => {
    await fingers("touchStart", two(195, from));
    for (let i = 1; i <= 10; i++) { await sleep(20); await fingers("touchMove", two(195, from + ((to - from) * i) / 10)); }
    if (!hold) { await fingers("touchEnd", []); await still(); }
  };
  await viewAs("List");
  await pinch(100, 120, true);
  await sleep(100);
  await shot("lib-zoom-pinching");
  const part = await page.evaluate(() => document.querySelector("section[aria-label=Songs] .cells.moving") !== null);
  check(part && (await density()) === 2, "part way: the layout follows the fingers");
  await fingers("touchEnd", []);
  await still();
  check((await density()) === 1, "letting go past the middle takes the next density", await density());
  await pinch(120, 86);
  check((await density()) === 2, "fingers together go back to the list", await density());
  await pinch(100, 104);
  check((await density()) === 2 && !(await page.locator("section[aria-label=Songs] .cells.moving").count()), "a small pinch springs back");
  check(!(await visible(".mini")) && !(await visible("[role=menu]")), "a pinch is no tap");

  // picking more than one
  await page.getByRole("button", { name: "Select", exact: true }).tap();
  await page.locator("section[aria-label=Songs] .row").nth(0).tap();
  await page.locator("section[aria-label=Songs] .row").nth(2).tap();
  await still();
  await shot("lib-select");
  check((await page.locator("[aria-label=Selection]").innerText()).includes("2 tracks"), "two rows picked");
  check((await back()) && (await sleep(500), !(await visible("[aria-label=Selection]"))) && (await visible("section[aria-label=Songs]")), "Back ends the selection, not the list");

  // sheets from the bottom
  await tap(button("Sort"));
  await still();
  await shot("07-sort-sheet");
  const item = await centre("[role=menu] [role=menuitem]");
  await swipe(195, item.y - 30, 195, item.y + 300, { steps: 10 });
  await still();
  check(!(await visible("[role=menu]")), "the menu sheet drags away");
  const first = await centre("section[aria-label=Songs] .row");
  await longPress(150, first.y);
  await still();
  check(await visible("[role=menu]"), "holding a row opens its menu");
  await shot("08-row-menu");
  await page.touchscreen.tap(195, 60);
  await still();
  await tap(button("More"));
  await still();
  await shot("09-overflow-menu");
  await page.touchscreen.tap(195, 60);
  await still();

  // play: the mini player
  await page.locator("section[aria-label=Songs] .row").first().tap();
  await page.locator(".mini").first().waitFor();
  await sleep(1500);
  await shot("10-mini-player");
  check(!(await now()), "a tap plays and stays in the library");

  // Now Playing: drag up, held half way, then let go
  const mini = await centre(".minibar .what");
  await swipe(150, mini.y, 150, mini.y - 460, { steps: 20, hold: true });
  await sleep(200);
  const half = await nowY();
  check(half > 250 && half < 500, "the sheet follows the finger", `at ${Math.round(half)} px`);
  await shot("11-now-opening");
  await lift();
  await still();
  check(await now(), "the drag opens Now Playing");
  await shot("12-now-playing");
  await swipe(195, 250, 195, 420, { steps: 8, ms: 40, hold: true });
  await sleep(150);
  await shot("13-now-closing");
  await lift();
  await still();
  check(await now(), "a short slow drag springs back");
  await swipe(195, 250, 195, 650, { steps: 8 });
  await still();
  check(!(await now()), "a drag down closes it");
  await tap(".minibar .what");
  await still();
  check(await now(), "a tap on the mini player opens it");

  // a flick leaves nothing behind that would take the next tap (it did, for about one in three)
  let lost = 0;
  for (let i = 0; i < 10; i++) {
    await swipe(195, 250, 195, 650, { steps: 8 });
    await still();
    await tap(".minibar .what");
    await still();
    if (!(await now())) { lost++; await tap(".minibar .what"); await still(); }
  }
  check(lost === 0, "a tap right after a flick is not lost", `${lost} of 10`);

  // the controls
  await tap(`.now ${button("Next track")}`);
  await tap(`.now ${button("Pause")}`);
  await sleep(500);
  check(await visible(`.now ${button("Play")}`), "pause");
  await tap(`.now ${button("Play")}`);
  await tap(`.now ${button("Previous track")}`);
  // the seek bars: the song's levels, a drag moves through it (to the right is back) and seeks on release
  const bar = await centre(".now .seek [role=slider]");
  await page.waitForFunction(() => !document.querySelector(".now .area.plain"), null, { timeout: 15000 }).catch(() => {});
  check((await page.locator(".now .area.plain").count()) === 0, "the seek bars have the song's levels");
  const clock = () => page.locator(".now .time.start").innerText().then((t) => t.split(":").reduce((s, x) => s * 60 + Number(x), 0));
  const t0 = await clock();
  await swipe(bar.x + bar.width / 3, bar.y, bar.x - bar.width / 3, bar.y, { hold: true });
  await sleep(200);
  check(await visible(".now .seeking"), "the time shows while dragging");
  check(!(await visible(`.now ${button("Pause")}`)) && !(await visible(`.now ${button("Next track")}`)), "and the buttons are gone");
  await shot("ui-seeking");
  await lift();
  await sleep(500);
  check((await clock()) > t0 + 20, "letting go seeks", `${t0} -> ${await clock()} s`);
  check((await now()) && (await visible(`.now ${button("Pause")}`)), "a drag on the seek bars does not move the sheet or press a button");
  await tap(`.now ${button("Like")}`);
  // the loudness, under the output button and in its menu
  check((await page.locator(".now .output .name").innerText()).startsWith("Loudness"), "the loudness shows under the output button");
  await nowMenu("Sound output", "Loudness and volume limit");
  await shot("14-loudness");
  check(!(await now()) && (await visible(".page .path")), "the output menu opens the Loudness page");
  await back();
  await still();
  check(await now(), "and Back returns to Now Playing");
  await tap(`.now ${button("More")}`);
  await still();
  await shot("15-now-menu");
  await page.touchscreen.tap(195, 60);
  await still();
  await tap(`.now ${button("Lyrics")}`);
  await sleep(1200);
  await shot("16-lyrics");
  check((await visible(".now .lyrics")) && (await visible(`.now ${button("Show cover")}`)) && (await visible(".now .volume")), "lyrics take the cover's place, the controls stay");
  await tap(`.now ${button("Lyrics")}`);
  await still();

  // the queue: a swipe up, or its button
  await swipe(195, 600, 195, 300, { steps: 10 });
  await still(); await sleep(500);
  check(await visible(".queue .clear"), "a swipe up on Now Playing opens the queue");
  await shot("18-queue");
  const titles = () => page.locator(".queue .item .t").allTextContents();
  const before = await titles();
  const grip = await centre(".queue .item .handle >> nth=2");
  await swipe(grip.x, grip.y, grip.x, grip.y + 172, { steps: 16, ms: 30, hold: true });
  await sleep(300);
  await shot("19-queue-reorder");
  await lift();
  await still();
  const after = await titles();
  check(after[5] === before[2] && after[2] === before[3], "the handle moves a song", `${before.slice(2, 6)} -> ${after.slice(2, 6)}`);
  await tap(`.now ${button("Show cover")}`);
  await still();
  check(!(await visible(".queue")) && (await now()), "the small cover closes the queue");
  await tap(`.now ${button("Queue")}`);
  await still();
  await swipe(195, 50, 195, 300, { steps: 8 });
  await still();
  check(!(await visible(".queue")) && (await now()), "a drag down on its header closes the queue");
  await tap(`.now ${button("Queue")}`);
  await still(); await sleep(500);

  // history: what was played is above the queue, out of sight until scrolled to
  const top = () => page.evaluate(() => document.querySelector(".queue .view")!.scrollTop);
  check((await top()) > 0 && (await page.locator(".queue .past").count()) > 0, "the history lies above the queue", await top());
  await page.evaluate(() => (document.querySelector(".queue .view")!.scrollTop = 0));
  await sleep(400);
  await shot("ui-history");
  check(await visible(".queue .forget"), "with its own Clear");
  await tap(".queue .forget");
  await still();
  check(!(await page.locator(".queue .past").count()) && (await titles()).length > 0, "which clears the history alone");

  // adding songs from the queue
  const listed = () => page.evaluate(() => JSON.parse(localStorage.getItem("dreepy.shell")!).list);
  await page.evaluate(() => (document.querySelector(".queue .view")!.scrollTop = 1e7));
  await sleep(400);
  await tap(".queue .add");
  await still();
  await page.locator("input[aria-label='Search songs to add']").fill("salt");
  await sleep(600);
  await shot("ui-add-songs");
  const added = (await page.locator(".sheet .row .t").first().innerText()).trim();
  await page.locator(".sheet .row .circ").first().tap();
  await sleep(300);
  check((await back()) && (await sleep(600), !(await visible(".sheet"))) && (await visible(".queue")), "Back closes the picker, the queue stays", await listed());
  await page.evaluate(() => (document.querySelector(".queue .view")!.scrollTop = 1e7));
  await sleep(400);
  check((await titles()).at(-1) === added, "its + adds the song to the queue's end", added);

  // Clear asks first
  await page.evaluate(() => (document.querySelector(".queue .view")!.scrollTop = 0));
  await sleep(300);
  await tap(".queue .clear");
  await still();
  check(await visible("[role=alertdialog]"), "Clear asks first");
  check((await back()) && (await sleep(500), !(await visible("[role=alertdialog]"))) && (await titles()).length > 0, "and Back keeps the queue");
  await tap(`.now ${button("Queue")}`);
  await still();

  // the tab bar lies under Now Playing: from the library it reaches everything
  await tap(`.now ${button("Collapse")}`);
  await still();
  await tap(button("Library"));
  await still();
  check(!(await now()), "the grab handle closes Now Playing");
  await shot("ui-library");
  await tap(button("Queue"));
  await still();
  check(await visible(".queue .clear"), "Queue opens from the library in one tap");
  check((await page.evaluate(() => (window as any).dreepyBack())) && (await sleep(700), !(await now())), "and Back returns to the library");
  await tap(button("Search"));
  await still();
  check(await visible(".search"), "Search from the bar");
  await tap(button("Library"));
  await still();
  check(!(await visible(".search")), "Library shuts the search");
  // the cover's colours behind Now Playing: a setting, remembered
  check((await page.locator(".now .backdrop .fields").count()) > 0, "the cover's colours are behind Now Playing");
  check((await page.locator(".backdrop").count()) === 1, "and not behind the library");
  await tap(button("Library"));
  await still();
  await tap(`.library .screen ${button("More")}`);
  await still();
  await page.getByRole("menuitem", { name: "Settings" }).tap();
  await still(); await sleep(500);
  const look = page.getByRole("switch", { name: "Album art in the background" });
  await shot("ui-settings");
  await look.tap();
  await still();
  check((await page.locator(".backdrop").count()) === 0 && (await page.evaluate(() => JSON.parse(localStorage.getItem("dreepy.shell")!).backdrop)) === false, "switched off, and remembered");
  await look.tap();
  await still();

  // the seek bar as a thin line: no levels, a drag along it moves through the song, the buttons gone meanwhile
  await page.getByRole("radio", { name: "Thin line" }).tap();
  await tap(button("Library"));
  await still();
  await openList("Songs");
  await page.locator("section[aria-label=Songs] .row img").nth(3).waitFor().catch(() => {});
  check((await page.locator("section[aria-label=Songs] .row img").evaluateAll((all: HTMLImageElement[]) => all.filter((i) => i.naturalWidth > 0).length)) > 3, "the rows have their covers");
  await tap(".minibar .what");
  await still();
  check(await visible(".now .area.line"), "the thin line is in the bars' place");
  const thin = await centre(".now .seek [role=slider]");
  const before$$ = await clock();
  await swipe(thin.x - thin.width / 4, thin.y, thin.x + thin.width / 4, thin.y, { hold: true });
  await sleep(200);
  check((await visible(".now .seeking")) && !(await visible(`.now ${button("Next track")}`)), "dragging the line: the time shows, the buttons are gone");
  await shot("ui-seek-line");
  await lift();
  await sleep(500);
  check((await clock()) > before$$ + 40 && (await visible(`.now ${button("Next track")}`)), "letting go seeks forward, and the buttons are back", `${before$$} -> ${await clock()} s`);
  await collapse();
  await tap(button("Library"));
  await still();
  await tap(`.library .screen ${button("More")}`);
  await still();
  await page.getByRole("menuitem", { name: "Settings" }).tap();
  await still(); await sleep(500);
  await page.getByRole("radio", { name: "Loudness bars" }).tap();
  await still();
  await tap(button("Library"));
  await still();
  await tap(".minibar .what");
  await still();

  // Reduce glass effects, and Fast animations: both settings, off at first
  const blur = () => page.evaluate(() => getComputedStyle(document.querySelector(".dock .mini")!).backdropFilter);
  /** How long the menu's rise takes, ms; -1: nothing moves. */
  const riseMs = async () => {
    await tap(`.now ${button("More")}`);
    // read on the next frames: Svelte starts the real animation after an empty first one
    const ms = await page.evaluate(async () => {
      let most = -1;
      for (let i = 0; i < 6; i++) {
        await new Promise(requestAnimationFrame);
        for (const a of document.querySelector(".sheet")?.getAnimations() ?? []) most = Math.max(most, Number(a.effect!.getComputedTiming().duration) / a.playbackRate);
      }
      return most;
    });
    await still();
    await back();
    await still();
    return ms;
  };
  const unhurried = await riseMs();
  const settingsRows = async (name: string) => {
    await tap(`.now ${button("Collapse")}`);
    await still();
    await openSettings();
    await page.getByRole("switch", { name }).tap();
    await still();
    await leave();
    await tap(".minibar .what");
    await still();
  };
  check((await blur()).includes("blur"), "the floating bars blur what is under them");
  await settingsRows("Reduce glass effects");
  check((await blur()) === "none" && (await page.evaluate(() => JSON.parse(localStorage.getItem("dreepy.shell")!).solid)) === true, "Reduce glass effects: solid fills, remembered");
  await settingsRows("Reduce glass effects");
  check((await page.evaluate(() => JSON.parse(localStorage.getItem("dreepy.shell")!).fast)) === false, "Fast animations is off at first");
  await settingsRows("Fast animations");
  const quick = await riseMs();
  check(unhurried > 0 && quick > 0 && quick <= unhurried * 0.6 && (await page.evaluate(() => JSON.parse(localStorage.getItem("dreepy.shell")!).fast)) === true, "Fast animations: about half the time, remembered", `${unhurried} -> ${quick} ms`);
  await page.emulateMedia({ reducedMotion: "reduce" });
  check((await riseMs()) <= 0, "reduced motion still wins");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await settingsRows("Fast animations");

  // links out of Now Playing
  await tap(".now .artist");
  await still(); await sleep(800);
  check(!(await now()), "Go to artist closes Now Playing");
  await shot("20-artist");
  await tap(".page " + button("Back"));
  await still();
  check(!(await visible(".page")), "Back returns to the library");
  await openList("Albums");
  await page.locator("section[aria-label=Albums] .tile").first().tap();
  await sleep(150);
  await shot("21-page-push");
  await still();
  await shot("22-album");
  await tap(".page " + button("Back"));
  await still();

  // ---------- the album page ----------
  const menuitem = (name: string) => page.getByRole("menuitem", { name, exact: true }).tap();
  const inPage = (sel: string) => page.locator(".page " + sel);
  const songTitles = () => inPage(".row .t").allTextContents();
  await page.locator("section[aria-label=Albums] .tile").nth(1).tap();
  await still(); await sleep(800);
  await shot("4b-album");
  // the pages have the library's controls
  const sorted = (all: string[]) => all.every((t, i) => !i || all[i - 1]!.localeCompare(t, undefined, { sensitivity: "base", numeric: true }) <= 0);
  const pageSort = async (name: string) => { await inPage(button("Sort")).tap(); await still(); await menuitem(name); await still(); };
  const trackOrder = await songTitles();
  await pageSort("Title");
  check(sorted(await songTitles()) && String(await songTitles()) !== String(trackOrder), "an album sorts by title");
  await pageSort("Track number");
  check(String(await songTitles()) === String(trackOrder), "and is back in track order");
  await inPage(button("Select")).tap(); await still();
  await inPage(".cell.row >> nth=0").tap(); await inPage(".cell.row >> nth=1").tap(); await sleep(300);
  check((await page.locator("[aria-label=Selection]").count()) === 1 && (await page.locator("[aria-label=Selection]").innerText()).includes("2 tracks selected"), "songs of a page are picked");
  await shot("dac-7-album-select");
  check((await back()) && (await sleep(500), !(await visible("[aria-label=Selection]"))) && (await visible(".page")), "Back ends the selection, not the page");
  await inPage(button("View")).tap(); await still(); await menuitem("Two columns"); await still();
  check((await inPage(".zoom").getAttribute("data-level")) === "4", "a page has the densities");
  await inPage(button("View")).tap(); await still(); await menuitem("List"); await still();
  await inPage("button.primary").tap();
  await still(); await sleep(800);
  await inPage(".buttons button").first().tap(); // pause: it is Play or Pause for the album that plays
  check((await inPage(".buttons button").first().innerText()).includes("Play"), "the album's button pauses it");
  await inPage(".buttons button").first().tap();
  await sleep(600);
  check((await inPage(".row.current .playing").count()) === 1, "the song that plays is marked");
  await shot("4b-album-playing");
  const row = await centre(".page .row >> nth=1");
  await longPress(150, row.y);
  await still();
  check(await visible("[role=menu]"), "holding a row of the page opens its menu");
  check((await page.evaluate(() => String(getSelection()))) === "", "and selects no text");
  await shot("4b-track-menu");
  check((await back()) && (await sleep(500), !(await visible("[role=menu]"))) && (await visible(".page")), "Back closes the menu first");
  await inPage(button("Like all")).tap();
  await sleep(600);
  check(await visible(".page " + button("Unlike all")), "like the whole album");
  await inPage(button("More")).tap();
  await still();
  await shot("4b-album-menu");
  await menuitem("Add to playlist");
  await still();
  await shot("4b-add-to-sheet");
  await page.locator(".sheet .pick", { hasText: "Evening drive" }).tap();
  await still();
  await page.setViewportSize({ width: 390, height: 640 }); // eight songs do not scroll the name away on a tall screen
  await inPage(".head").evaluate((e: Element) => (e.closest(".view")!.scrollTop = 420));
  await sleep(400);
  await shot("4b-album-scrolled");
  check(await visible(".page header .small.away"), "the name moves to the top bar");
  await page.setViewportSize({ width: 390, height: 844 });
  check((await back()) && (await sleep(700), !(await visible(".page"))), "Back closes the page");

  // ---------- playlists: the page, editing, rename, delete ----------
  await openList("Playlists");
  await sleep(500);
  await page.locator("section[aria-label=Playlists] .row", { hasText: "Evening drive" }).tap();
  await still(); await sleep(800);
  await shot("4b-playlist");
  const was = await songTitles();
  check(was.length === 8, "the album is in the playlist", was.length);
  await pageSort("Title");
  check(sorted(await songTitles()), "a playlist sorts for looking");
  await shot("dac-8-playlist-sorted");
  await inPage(button("Edit playlist")).tap();
  await still();
  check(String(await page.locator(".page .edit .item .t").allTextContents()) === String(was), "editing is still in its own order");
  await back(); await still();
  await pageSort("Playlist order");
  check(String(await songTitles()) === String(was), "and its own order is one choice away");
  await inPage(button("Edit playlist")).tap();
  await still();
  await shot("4b-edit");
  const edit = ".page .edit .item";
  const g = await centre(`${edit}:nth-child(2) .handle`);
  await swipe(g.x, g.y, g.x, g.y + 192, { steps: 16, ms: 30, hold: true });
  await sleep(300);
  await shot("4b-edit-drag");
  await lift();
  await still();
  const moved = await page.locator(edit + " .t").allTextContents();
  check(moved[4] === was[1] && moved[1] === was[2], "the handle moves a song of the playlist", `${was.slice(1, 5)} -> ${moved.slice(1, 5)}`);
  await tap(`${edit}:nth-child(1) ${button("Remove " + was[0])}`);
  await still();
  check((await page.locator(edit).count()) === 7, "a song is removed");
  await inPage(button("Rename playlist")).tap();
  await still();
  await page.locator("input[aria-label='Playlist name']").fill("Night drive");
  await shot("4b-rename-sheet");
  await page.getByRole("button", { name: "Rename", exact: true }).last().tap();
  await still();
  check((await inPage(".edit h1").innerText()) === "Editing Night drive", "rename");
  await inPage(button("Delete playlist")).tap();
  await still();
  await shot("4b-delete-sheet");
  check((await back()) && (await sleep(500), !(await visible(".sheet"))) && (await visible(".edit")), "Back closes the dialog");
  check((await back()) && (await sleep(500), !(await visible(".edit"))) && (await visible(".page")), "Back closes the editing view");
  check((await songTitles()).length === 7, "the page has the edited list");
  await inPage(button("Edit playlist")).tap();
  await still();
  await inPage(button("Delete playlist")).tap();
  await still();
  await page.getByRole("button", { name: "Delete", exact: true }).tap();
  await still();
  check(!(await visible(".page")) && !(await page.locator("section[aria-label=Playlists] .row", { hasText: "Night drive" }).count()), "delete");
  await page.locator("section[aria-label=Playlists] .row", { hasText: "Liked Songs" }).tap();
  await still(); await sleep(800);
  await shot("4b-liked");
  check((await songTitles()).length >= 8 && !(await visible(".page " + button("Delete playlist"))), "Liked Songs has its songs");
  await back();
  await still();

  // ---------- the artist page ----------
  await openList("Album artists");
  await page.locator('section[aria-label="Album artists"] .row').first().tap();
  await still(); await sleep(800);
  await shot("4b-artist");
  await inPage(button("View")).tap(); await still(); await menuitem("Covers and names"); await still(); await sleep(500);
  check((await inPage(".cell.tile").count()) > 0 && (await inPage(button("Sort")).count()) === 1, "an artist's albums sort and zoom");
  await shot("dac-9-artist");
  await back();
  await still();

  // ---------- plays ----------
  const plays = () => page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((r) => { const q = indexedDB.open("dreepy"); q.onsuccess = () => r(q.result); });
    const all = await new Promise<any[]>((r) => { const q = db.transaction("tracks").objectStore("tracks").getAll(); q.onsuccess = () => r(q.result); });
    db.close();
    return all.filter((t) => t.plays).map((t) => ({ plays: t.plays as number, title: t.title as string }));
  });
  check(!(await plays()).length, "a few seconds of a song are no play", JSON.stringify(await plays()));
  // half the song goes by, sixteen times as fast (still sound that really played: each look at it moved less than a second)
  await page.evaluate(() => {
    const play = HTMLMediaElement.prototype.play;
    (window as any).__play = play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) { this.defaultPlaybackRate = this.playbackRate = 16; (window as any).__el = this; return play.call(this); };
  });
  await tap(".minibar " + button("Pause")).catch(() => {});
  await sleep(400);
  await tap(".minibar " + button("Play")).catch(() => {});
  for (let i = 0; i < 60 && !(await plays()).length; i++) await sleep(500);
  const counted = await plays();
  check(counted.length === 1 && counted[0]!.plays === 1, "half a song heard counts one play, kept with the song", JSON.stringify(counted));
  // its own speed again, also for what plays later
  await page.evaluate(() => { const el = (window as any).__el as HTMLMediaElement; el.defaultPlaybackRate = el.playbackRate = 1; HTMLMediaElement.prototype.play = (window as any).__play; });
  for (const name of ["Most played", "Recently played"]) {
    await openList(null);
    await page.locator(".library .view-row", { hasText: name }).tap(); await still();
    check(String(await page.locator(`section[aria-label="${name}"] .row .t`).allInnerTexts()) === counted[0]?.title, `${name} lists it`);
  }
  await shot("lib-recent");
  await openList(null);
  await shot("lib-front");
  for (const name of ["Genres", "Years", "Composers", "Folders", "Folder hierarchy"]) {
    await page.locator(".library .view-row").filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).tap(); await still();
    await shot("lib-" + name.toLowerCase().replace(" ", "-"));
    const n = await page.locator(`section[aria-label="${name}"] .cell`).count();
    check(name === "Genres" || name === "Composers" ? !n && (await visible(".library .none")) : n > 0, `${name}: ${n ? "rows" : "says why it is empty"}`);
    if (name === "Folders") {
      await page.locator('section[aria-label=Folders] .row').first().tap(); await still();
      check((await page.locator(".library .row").count()) > 0, "a folder opens its songs");
      await back(); await still();
    }
    if (name === "Folder hierarchy") {
      const shownNames = () => page.locator(`section[aria-label="${name}"] .cell .t`).allTextContents();
      const before = await shownNames();
      await tap(`.library .screen ${button("Sort")}`); await still();
      await page.getByRole("menuitem", { name: "Descending", exact: true }).tap(); await still();
      const after = await shownNames();
      check(after.length > 1 && after[0] !== before[0] && after.every((t, i) => !i || after[i - 1]!.localeCompare(t, undefined, { sensitivity: "base", numeric: true }) >= 0), "the folder tree sorts", `${before.slice(0, 2)} -> ${(await shownNames()).slice(0, 2)}`);
      await shot("dac-10-tree");
      await tap(`.library .screen ${button("Sort")}`); await still();
      await page.getByRole("menuitem", { name: "Ascending", exact: true }).tap(); await still();
    }
    await openList(null);
  }
  await openList("Songs");

  // ---------- search ----------
  await tap(button("Search"));
  await still();
  check(await page.evaluate(() => document.activeElement?.getAttribute("aria-label") === "Search"), "the search field has the focus");
  await page.locator("input[aria-label=Search]").fill("salt");
  await sleep(1200);
  await shot("4b-search");
  const results = () => page.locator(".search .results section", { has: page.locator("h2", { hasText: "Tracks" }) }).locator(".row .t").allInnerTexts();
  const relevant = await results();
  await tap(".search " + button("Sort tracks")); await still();
  await page.getByRole("menuitem", { name: "Title", exact: true }).tap(); await still();
  const byName$ = await results();
  check(byName$.length > 1 && byName$.every((t, i) => !i || byName$[i - 1]!.localeCompare(t, undefined, { sensitivity: "base", numeric: true }) <= 0), "unfiltered results sort by group");
  await shot("dac-11-search-sorted");
  await tap(".search " + button("Sort tracks")); await still();
  await page.getByRole("menuitem", { name: "Relevance", exact: true }).tap(); await still();
  check(String(await results()) === String(relevant), "and back to relevance");
  await page.evaluate(() => (document.querySelector(".search .results")!.scrollTop = 0));
  await page.getByRole("button", { name: "Albums", exact: true }).tap();
  await sleep(600);
  await shot("4b-search-albums");
  check((await page.locator(".search h2").allTextContents()).join() === "Albums", "a chip filters");
  await page.locator(".search .row").first().tap();
  await still(); await sleep(600);
  check(!(await visible(".search")) && (await visible(".page .head")), "a result opens its page");
  await back();
  await still();
  check((await visible(".search")) && (await page.locator("input[aria-label=Search]").inputValue()) === "salt", "Back returns to the search");
  await page.getByRole("button", { name: "Albums", exact: true }).tap();
  await page.getByRole("button", { name: "Tracks", exact: true }).tap();
  await sleep(600);
  await page.locator(".search .row").first().tap();
  await sleep(800);
  check((await visible(".search")) && (await page.locator(".search .row.current").count()) === 1, "a tapped track plays, the search stays");
  await shot("4b-search-playing");
  const found = () => page.locator(".search .row .t").allInnerTexts();
  const unsorted = await found();
  await tap(".search " + button("Sort")); await still();
  await page.getByRole("menuitem", { name: "Descending" }).tap(); await still();
  await shot("lib-search-sorted");
  check(String(await found()) !== String(unsorted) && (await visible(".search .letters")) && (await visible(".search " + button("Shuffle all"))), "a filtered search sorts, has the letters and shuffle");
  await tap(".minibar .what");
  await still();
  check((await back()) && (await sleep(700), !(await now())) && (await visible(".search")), "Back closes Now Playing over the search");
  check((await back()) && (await sleep(700), !(await visible(".search"))), "Back closes the search");
  check((await back()) && (await sleep(700), (await page.locator(".library .view-row").count()) === 16), "Back goes from a list to the library's front");
  check(!(await back()), "at the root Back is left to Android");
  await openList("Albums");

  // settings: from the overflow menu, and from Now Playing
  await openSettings();
  await shot("23-settings");
  const sound = () => page.locator(".page").last().innerText();
  check(!(await page.locator(".page [data-place]").count()) && !(await sound()).includes("Visualiser"), "no places and no sidebar visualiser in the app");
  for (const [name, file] of [["Loudness", "29-settings-gear"], ["Set by ear", "27-settings-ear"], ["Magic finder", "29b-settings-magic"], ["Library", "29c-settings-library"], ["Export and reset", "29d-settings-export"], ["Loudness lab", "29e-settings-lab"], ["Advanced", "30-settings-advanced"]]) {
    await openRow(name!);
    await shot(file!);
    check(await page.locator(".page .set-hd h2").innerText().then((t) => t.endsWith(name!)), `the ${name} page`);
    if (name === "Magic finder") check(!(await sound()).includes("Needs a computer"), "the Magic finder works on the phone's volume");
    await back();
    await still();
    check(await visible(".page .sound"), `Back from ${name} goes to the Sound page`);
  }
  for (const [name, file] of [["Equalizer", "25-settings-eq"], ["Spatial audio", "28-settings-spatial"]]) {
    await openRow(name!); // opens in place
    await shot(file!);
  }
  await openRow("Advanced");
  const advanced = await sound();
  check(advanced.includes("USB DAC output") && !/Bit-perfect playback|Equalizer APO|EasyEffects|Intro/.test(advanced), "Advanced: the USB DAC, nothing of the computer's");
  for (const [name, file] of [["Volume boost", "26-settings-boost"], ["About", "31-settings-about"]]) {
    await openRow(name!);
    await shot(file!);
    if (name === "About") {
      check(!(await sound()).includes("What works where"), "About says nothing of places");
      await page.getByRole("link", { name: "Open guide" }).tap();
      await still(); await sleep(600);
      await shot("32-guide");
      check(new URL(page.url()).pathname === "/player" && (await visible(".page .doc article h1")) && (await visible(".minibar .mini")), "the guide opens inside the app");
      await back();
      await still();
    }
    await tap(".page " + button("Back to Advanced")); // the page's own arrow
    await still();
  }
  await back();
  await still();
  await back();
  await still();
  check(!(await visible(".page")), "and out to the library");

  // the phone's volume (PhoneVolume): the level and with it the boost follow it, until the switch is off
  await openSettings("Loudness");
  // "You hear" of "Why this loud", dB
  const level = async () => Number((await page.locator(".page .path .end .n").innerText()).replace("−", "-").replace(" dB", ""));
  const phone = async (db: number, scalar: number) => {
    await page.evaluate((v) => { const w = window as any; Object.assign(w.__phone, v); w.__volume?.({ ...w.__phone }); }, { db, scalar });
    await sleep(400);
  };
  const followRow = page.locator(".page .set-row", { hasText: "Follow the phone volume" }).first();
  const page$ = () => page.locator(".page").last().innerText();
  const at40 = await level();
  check((await followRow.innerText()).includes("Now 40%"), "the phone's volume is read");
  check(!(await page$()).includes("Reminder only"), "no note to write the volume down where it is read");
  await followRow.scrollIntoViewIfNeeded();
  await shot("31b-phone-volume");
  await phone(-40, 0.2);
  const at20 = await level();
  check(at20 < at40 && (await followRow.innerText()).includes("Now 20%"), "a change of the phone's volume moves the level", `${at40} -> ${at20}`);
  await followRow.getByRole("switch").tap();
  await still();
  const off = await level();
  await phone(-10, 0.5);
  check((await level()) === off && (await followRow.innerText()).includes("Off."), "with the switch off the phone's volume is not followed", off);
  await followRow.getByRole("switch").tap();
  await still();
  check((await level()) !== off && (await followRow.innerText()).includes("Now 50%"), "and with it on again it is", await level());
  const limit = page.locator(".page input[title='Volume limit, %']");
  check((await limit.inputValue()) === "100" && (await page$()).includes("100%: no limit"), "the app starts without a volume limit");
  await limit.fill("60");
  await limit.press("Enter");
  await still();
  await phone(-4, 0.8);
  check((await page$()).includes("Silent: the phone volume is over your limit"), "over the volume limit the page says so");
  await leave();
  check((await page.locator(".cut").first().innerText()).includes("the phone volume is 80%"), "the cut is said in the phone's words");
  await page.locator(".minibar").scrollIntoViewIfNeeded();
  await shot("31c-cut");
  await page.locator(".main .cut").getByRole("button", { name: "Change limit" }).tap();
  await still(); await sleep(500);
  check(await limit.isVisible(), "Change limit opens the page with the limit");
  await phone(-20, 0.4);
  await back();
  await still();
  check(!(await visible(".page")), "Back from there leaves the settings");
  await tap(".minibar .what");
  await still();
  await nowMenu("Sound output", "Sound settings");
  check(!(await now()) && (await visible(".page .sound")), "sound settings from Now Playing");
  await back();
  await still();
  check(await now(), "Back from them returns to Now Playing");

  // theatre mode: from Now Playing, over everything, upright and on its side
  const bars = () => page.evaluate(() => (window as any).__media.filter((m: any) => m.method === "theatre").at(-1) as { full: boolean; awake: boolean });
  if (!(await visible(`.now ${button("Pause")}`))) await tap(`.now ${button("Play")}`);
  await nowMenu("More", "Theatre mode");
  await sleep(200);
  check((await visible(".theatre")) && (await bars()).full && (await bars()).awake, "theatre mode opens, takes the screen and keeps it on");
  const small = () => page.locator(".theatre header button:visible, .theatre .controls button:visible").evaluateAll((all: Element[]) => all.filter((b) => { const r = b.getBoundingClientRect(); return (r.width < 40 || r.height < 40) && !b.closest(".info") && b.closest(".theatre header, .theatre .controls"); }).map((b) => b.outerHTML.slice(0, 80)));
  check(!(await small()).length, "its buttons are big enough for a finger", await small());
  for (const [w, h, side] of [[390, 844, "upright"], [844, 390, "side"]] as const) {
    await page.setViewportSize({ width: w, height: h });
    await still();
    await shot(`th-${side}`);
    const out = await page.locator(".theatre .transport button, .theatre header button").evaluateAll((all: Element[]) => all.filter((b) => { const r = b.getBoundingClientRect(); return r.left < 0 || r.top < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1; }).length);
    check(out === 0, `theatre mode fits, ${side}`, out);
    for (const view of ["Lyrics", "Queue"]) {
      const b = page.locator(".theatre header").getByRole("button", { name: view });
      const was = await b.getAttribute("aria-pressed");
      if (was !== "true") await b.tap();
      await still(); await sleep(400);
      await shot(`th-${side}-${view.toLowerCase()}`);
      await b.tap();
      await still();
      if (was === "true") { await b.tap(); await still(); }
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await still();
  await tap(`.theatre ${button("Pause")}`);
  await still();
  check((await bars()).full && !(await bars()).awake, "paused, the screen may go off");
  await back();
  await still();
  check(!(await page.locator(".theatre").count()) && !(await bars()).full && (await now()), "Back closes theatre mode, for Now Playing");
  await tap(`.now ${button("Collapse")}`);
  await still();

  // USB DAC output (UsbOutput). Off, nothing of it is used and the chain is the website's
  const dac = () => page.evaluate(() => { const w = window as any, u = w.__usb, c = w.__ctxs.at(-1); return { calls: u.calls.map((x: any) => x.method), opened: u.calls.filter((x: any) => x.method === "open").at(-1), commands: u.commands.join(" "), frames: u.frames, loud: u.loud, contexts: w.__ctxs.length, rate: c?.sampleRate, asked: c?.asked ?? null, state: c?.state }; });
  const media = () => page.evaluate(() => { const u = (window as any).__media.filter((m: any) => m.method === "update").at(-1); return { state: u.state as string, position: u.position as number }; });
  const playing = async () => (await media()).state === "playing";
  const mini$ = async (name: "Play" | "Pause") => { await tap(`.minibar ${button(name)}`); await sleep(500); };
  if (!(await playing())) await mini$("Play");
  const before$ = await dac();
  check(!before$.calls.some((c: string) => c !== "devices") && before$.frames === 0 && before$.contexts === 1 && before$.asked === null, "USB output off: nothing of it is used, one context at the browser's rate", JSON.stringify([before$.calls, before$.contexts, before$.asked]));
  const settings = () => openSettings("Advanced");
  /** A look at the Loudness page (the phone volume's row and the level), from the library and back. */
  const loudness = async <T>(look: () => Promise<T>): Promise<T> => { await openSettings("Loudness"); const got = await look(); await leave(); return got; };
  const lvl = () => level();
  const card = page.locator(".page .usb");
  // not scrollIntoViewIfNeeded: centring would also scroll the shell's clipped frame, which no finger can
  const into = (l: any) => l.evaluate((e: Element) => e.scrollIntoView({ block: "nearest" }));
  const press = async (l: any) => { await still(); await into(l); await l.tap(); };
  const dacSwitch = card.getByRole("switch", { name: "USB DAC output" });
  const flip = () => press(dacSwitch);
  const named = (name: string) => card.getByRole("button", { name });
  await settings();
  await into(card);
  await shot("bp-1-off");
  await flip();
  await still();
  check((await card.innerText()).includes("Turn your DAC or amplifier down first") && !(await dac()).calls.includes("open") && (await playing()), "switching on first warns, and nothing changes yet");
  await shot("bp-2-warning");
  await press(named("Cancel"));
  await still();
  check((await dacSwitch.getAttribute("aria-checked")) === "false", "Cancel leaves it off");
  await mini$("Pause"); await mini$("Play"); // a fresh place
  const at = (await media()).position;
  await flip();
  await press(named("Turn on"));
  await sleep(1500);
  const on = await dac();
  check(!(await playing()), "turning it on leaves a playing song paused");
  check(on.opened?.rate === 8000 && on.opened?.sourceBits > 0 && on.rate === 8000 && on.asked === 8000, "the chain runs at the song's rate", JSON.stringify([on.opened, on.rate]));
  await into(card);
  check((await card.innerText()).includes("Direct to DAC") && (await card.innerText()).includes("Android confirmed"), "the status says what Android confirmed");
  await shot("bp-3-on");
  await press(named("Diagnostics"));
  await sleep(1300);
  await into(card.locator("pre"));
  check((await card.locator("pre").innerText()).includes("accepted by Android: bit-perfect, 8000 Hz"), "the diagnostics can be read out");
  await shot("bp-4-diagnostics");
  await leave();
  check(await loudness(async () => (await followRow.innerText()).includes("Not used while")), "the phone's volume is not followed for it");
  await mini$("Play");
  // (the notification is only told the place again when it plays: paused right after the move it says 0)
  check((await media()).position >= at - 0.5, "where it was", `${at} -> ${(await media()).position}`);
  const a = await dac();
  await sleep(3000);
  const b = await dac();
  check(b.frames - a.frames > 8000 && b.frames - a.frames < 40000 && !b.loud, "playing sends the chain's samples at the DAC's pace (these songs are silence)", `${b.frames - a.frames} frames in 3 s`);
  await page.evaluate(() => ((window as any).__usb.speed = 0.3));
  let held = 0;
  for (let i = 0; i < 80; i++) { await sleep(100); if ((await dac()).state === "suspended") held++; }
  const slow = await dac();
  await sleep(2000);
  const slower = await dac();
  check(held > 10 && slower.frames - slow.frames < 12000, "a slower DAC holds the context back", `held ${held}/80, ${slower.frames - slow.frames} frames in 2 s`);
  await page.evaluate(() => ((window as any).__usb.speed = 1));
  await sleep(3000);
  const again = await dac();
  await sleep(2000);
  check((await dac()).frames - again.frames > 6000, "and it goes on when the DAC has caught up");
  await mini$("Pause");
  const p1 = await dac();
  await sleep(1200);
  check((await dac()).frames === p1.frames && /pause/.test(p1.commands), "paused, nothing is sent");
  await tap(".minibar .what");
  await still();
  const flushes = (await dac()).commands.split("flush").length;
  await tap(`.now ${button("Play")}`).catch(() => {});
  await sleep(300);
  const sbar = await centre(".now .seek [role=slider]");
  await swipe(sbar.x - sbar.width / 4, sbar.y, sbar.x + sbar.width / 4, sbar.y);
  await sleep(500);
  check((await dac()).commands.split("flush").length > flushes, "a seek drops what waits");
  const n = (await dac()).commands.split("flush").length;
  await tap(`.now ${button("Next track")}`);
  await sleep(1500);
  check((await dac()).commands.split("flush").length > n && (await playing()) && (await dac()).contexts === again.contexts, "the next song goes on on the same chain");
  await tap(`.now ${button("Collapse")}`);
  await still();

  // the DAC is pulled out
  await page.evaluate(() => { const u = (window as any).__usb; u.dacs = []; u.rate = 0; u.on.lost({ reason: "The DAC was unplugged" }); });
  await sleep(1500);
  const gone = await dac();
  check(!(await playing()) && gone.asked === null, "unplugged: paused, the chain back at the browser's rate", JSON.stringify([gone.rate, gone.asked]));
  await mini$("Play");
  await sleep(1000);
  check((await playing()) && (await dac()).frames === gone.frames, "and plays the normal way when asked to", JSON.stringify([await media(), (await dac()).frames - gone.frames]));
  await settings();
  await into(card);
  check((await card.innerText()).includes("Playing the normal way") && (await card.innerText()).includes("No USB DAC is connected"), "with the reason");
  await shot("bp-5-no-dac");
  // and a DAC that cannot take the rate comes
  await page.evaluate(() => { const u = (window as any).__usb; u.dacs = [{ name: "Test DAC", formats: [{ rate: 44100, bits: 16 }] }]; u.on.devices({}); });
  await sleep(1500);
  check(!(await playing()) && (await card.innerText()).includes("does not take 8 kHz") && (await dac()).asked === null, "a rate the DAC does not take plays the normal way, and says so");
  await into(card);
  await shot("bp-6-rate");
  // a rate only Dreepy's own driver has: Android's permission first, asked by a tap
  const driven = (extra: object) => page.evaluate((extra) => { const u = (window as any).__usb; u.dacs = [{ name: "Test DAC", formats: [{ rate: 44100, bits: 16 }], driver: [8000], ...extra }]; u.on.devices({}); }, extra);
  await driven({});
  await sleep(1500);
  check((await card.innerText()).includes("needs your permission") && !(await dac()).calls.includes("permit"), "our own driver says it needs the permission, and does not ask by itself");
  await press(named("Allow USB access"));
  await sleep(1500);
  const own = await card.innerText();
  check(!(await playing()) && own.includes("Direct to DAC") && own.includes("own USB driver") && own.includes("-20 dB") && (await dac()).asked === 8000, "with it, the song moves to the driver, paused, at the DAC's safe level", own);
  await into(card);
  await shot("usb-1-driver");
  await card.getByRole("slider", { name: "DAC volume" }).fill("-30");
  await sleep(300);
  check((await page.evaluate(() => (window as any).__usb.calls.filter((c: any) => c.method === "volume").at(-1)?.db)) === -30, "the slider moves the DAC's volume");
  // Follow DAC volume: the DAC's dB is the system volume of the boost's level, and never of the volume limit
  const follow = card.getByRole("switch", { name: "Follow DAC volume" });
  const key = async (db: number) => { await page.evaluate((db) => (window as any).__usb.key(db), db); await sleep(500); };
  await leave();
  const unfollowed = await loudness(lvl);
  await settings();
  check((await follow.getAttribute("aria-checked")) === "false" && (await card.innerText()).includes("Experimental"), "Follow DAC volume is off by default, marked experimental", unfollowed);
  await press(follow);
  await sleep(500);
  await into(follow);
  await shot("dacvol-1");
  await leave();
  const followed = await loudness(async () => { await shot("dacvol-2"); return lvl(); });
  check(followed < unfollowed - 10, "on, the level estimate takes the DAC's dB", `${unfollowed} -> ${followed}`);
  const dropped = (await dac()).commands.split("flush").length;
  await key(-28);
  check((await loudness(lvl)) > followed && (await dac()).commands.split("flush").length === dropped, "a volume key moves it, a small step keeps what waits");
  await key(0);
  check((await dac()).commands.split("flush").length > dropped, "a large rise of the DAC drops what waits");
  check(await loudness(async () => (await lvl()) >= unfollowed && !(await page.locator(".cut").count()) && !(await page$()).includes("over your limit")), "at full DAC volume: no volume limit cut or warning");
  await key(-30);
  check((await page.evaluate(() => (window as any).__usb.calls.filter((c: any) => c.method === "volume").length)) === 1, "following never sets the DAC's volume");
  await mini$("Play");
  const d1 = await dac();
  await sleep(2000);
  check((await playing()) && (await dac()).frames - d1.frames > 6000, "and it plays through it");
  // a rate neither has: off the driver waits for a press of play
  await page.evaluate(() => { const u = (window as any).__usb; u.dacs[0].driver = []; });
  await tap(".minibar .what");
  await still();
  await tap(`.now ${button("Next track")}`);
  await sleep(1500);
  check(!(await playing()) && (await dac()).asked === null, "a song the driver cannot take leaves it paused, not on the speaker");
  await tap(`.now ${button("Collapse")}`);
  await still();
  await openSettings("Loudness");
  const rerouted = await lvl();
  await phone(-30, 0.3);
  check((await lvl()) < rerouted, "off our driver the DAC's level is not used: the phone's is", `${rerouted} -> ${await lvl()}`);
  await phone(-20, 0.4);
  await leave();
  await settings();
  check(!(await card.innerText()).includes("Follow DAC volume"), "and its switch is not offered");
  await leave();
  await page.evaluate(() => (window as any).__usb.on.lost({ reason: "The DAC was unplugged" }));
  await settings();
  await driven({ allowed: true, noVolume: true });
  await sleep(1500);
  check((await card.innerText()).includes("no volume control: it plays at full level"), "a DAC without a volume control is said to play at full level");
  await into(card);
  await shot("usb-2-no-volume");
  await flip();
  await sleep(800);
  await leave();
  await mini$("Play");
  const offAgain = await dac();
  await sleep(1000);
  check((await playing()) && offAgain.asked === null && (await dac()).frames === offAgain.frames, "switched off it is as before");
  await mini$("Pause");

  // Pure, and the choice of route. A song element wired straight to real speakers would be Pure's samples outside the DAC
  await page.evaluate(() => {
    const w = window as any, connect = AudioNode.prototype.connect as any;
    w.__bare = 0;
    AudioNode.prototype.connect = function (this: AudioNode, to: any, ...rest: any[]) {
      if (this instanceof MediaElementAudioSourceNode && to instanceof AudioDestinationNode) w.__bare++;
      return connect.call(this, to, ...rest);
    };
    w.__usb.dacs = [{ name: "Test DAC", formats: [{ rate: 44100, bits: 16 }, { rate: 96000, bits: 24 }, { rate: 8000, bits: 16 }], driver: [8000, 44100], allowed: true }];
    w.__usb.on.devices({});
  });
  /** What goes to the DAC for `ms` of the next song (noise of `bits`), and the file's own samples. */
  const sent = async (bits: 16 | 24, ms = 2500) => {
    noise = bits;
    await tap(".minibar .what");
    await still();
    await page.evaluate(() => ((window as any).__usb.kept = []));
    await tap(`.now ${button("Next track")}`);
    await sleep(1500);
    if (!(await playing())) await tap(`.now ${button("Play")}`);
    await sleep(ms);
    await tap(`.now ${button("Pause")}`);
    await sleep(500);
    const b64 = await page.evaluate(() => {
      const chunks: Float32Array[] = (window as any).__usb.kept, all = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
      let at = 0;
      for (const c of chunks) { all.set(c, at); at += c.length; }
      (window as any).__usb.kept = null;
      const bytes = new Uint8Array(all.buffer);
      let s = "";
      for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
      return btoa(s);
    });
    await tap(`.now ${button("Collapse")}`);
    await still();
    return Buffer.from(b64, "base64");
  };
  /** The converter's PCM (the Java the app runs) against the file, frame for frame from the first sound. */
  const compare = (floats: Buffer, bits: 16 | 24, out: 16 | 24 | 32) => {
    const pcm = execFileSync("java", ["-cp", classes, "Convert", String(out), String(bits)], { input: floats, maxBuffer: 1 << 28 });
    const src = execFileSync("ffmpeg", ["-loglevel", "error", "-i", NOISE[bits].file, "-f", "s32le", "-"], { maxBuffer: 1 << 28 });
    const width = out / 8, frames = pcm.length / width / 2;
    const got = (i: number) => pcm.readIntLE(i * width, width === 4 ? 4 : width);
    const want = (i: number) => (src.readInt32LE(i * 4) >> (32 - bits)) * 2 ** (out - bits);
    let first = 0;
    while (first < frames && !got(first * 2) && !got(first * 2 + 1)) first++;
    // where in the file the first sound is from (its start, give or take what the element dropped)
    let from = -1;
    for (let at = 0; at < src.length / 8 - 16 && from < 0; at++) {
      let same = true;
      for (let k = 0; same && k < 32; k++) same = got(first * 2 + k) === want(at * 2 + k);
      if (same) from = at;
    }
    let n = 0, wrong = 0, end = frames; // (after the pause the element gives zeros, which fill the last message)
    while (end > first && !got((end - 1) * 2) && !got((end - 1) * 2 + 1)) end--;
    for (; from >= 0 && first + n < end && from + n < src.length / 8; n++) if (got((first + n) * 2) !== want((from + n) * 2) || got((first + n) * 2 + 1) !== want((from + n) * 2 + 1)) wrong++;
    return { heard: frames - first, frames: n, wrong, from };
  };
  await settings();
  await flip();
  await press(named("Turn on"));
  await sleep(1000);
  await leave();
  const plain = compare(await sent(16), 16, 16);
  check(plain.heard > 4096 && plain.from < 0, "without Pure the chain changes the samples (so the check can fail)", JSON.stringify(plain));
  await settings();
  const pure = card.getByRole("switch", { name: "Pure" });
  await press(pure);
  await still();
  check((await card.innerText()).includes("no longer matched in loudness") && (await pure.getAttribute("aria-checked")) === "true" && !(await page.evaluate(() => (window as any).__usb.kept)) && !(await card.innerText()).includes("Pure is on"), "Pure warns first");
  await shot("dac-1-pure-warning");
  await press(named("Turn on Pure"));
  await sleep(1000);
  check(!(await playing()), "and is applied paused");
  await leave();
  for (const bits of [16, 24] as const) {
    const floats = await sent(bits);
    for (const out of bits === 16 ? [16, 24, 32] as const : [24, 32] as const) {
      const r = compare(floats, bits, out);
      check(r.from >= 0 && r.from < 4096 && r.frames > NOISE[bits].rate && r.wrong === 0, `Pure: a ${bits}-bit file reaches the converter's ${out} bits sample for sample`, JSON.stringify(r));
    }
  }
  await settings();
  await into(card);
  check((await card.innerText()).includes("Pure is on") && (await card.innerText()).includes("bit-perfect)"), "the card says what Pure does to this song");
  await shot("dac-2-pure-on");
  await leave();
  await openSettings("Loudness");
  check((await page.locator(".shared.skipped").count()) > 0, "the sound pages say Pure skips them, greyed");
  await shot("dac-3-greyed");
  await leave();
  await tap(".minibar .what");
  await still();
  check((await page.locator(".now").innerText()).includes("Pure · bit-perfect") && (await page.locator(".now .volume.pure").count()) === 1 && !(await page.locator(".now .volume [role=slider]").count()), "Now Playing says Pure is on, in the volume's place");
  await shot("dac-4-now-pure");
  // pulled out: the chain is back before anything reaches the speaker
  await page.evaluate(() => { const u = (window as any).__usb; u.dacs = []; u.rate = 0; u.on.lost({ reason: "The DAC was unplugged" }); });
  await sleep(1500);
  check(!(await playing()) && !(await page.locator(".now .volume.pure").count()) && (await page.locator(".now .volume [role=slider]").count()) === 1 && !(await page.locator(".now").innerText()).includes("Pure"), "unplugged: paused, and the volume is Dreepy's again", JSON.stringify([await playing(), await page.locator(".now .volume").allInnerTexts(), await page.locator(".now").getAttribute("class")]));
  await tap(`.now ${button("Play")}`);
  await sleep(1000);
  check((await playing()) && (await dac()).asked === null && (await page.evaluate(() => (window as any).__bare)) === 0, "the speaker gets the whole chain, never the bare song");
  await tap(`.now ${button("Pause")}`);
  await tap(`.now ${button("Collapse")}`);
  await still();

  // the route
  await page.evaluate(() => { const u = (window as any).__usb; u.dacs = [{ name: "Test DAC", formats: [{ rate: 96000, bits: 24 }], driver: [96000], allowed: true }]; u.on.devices({}); });
  await sleep(1000);
  await settings();
  const route = card.getByRole("combobox", { name: "Route" });
  await into(route);
  await route.selectOption("usb");
  await still();
  check((await card.innerText()).includes("Turn your DAC or amplifier down first") && (await dac()).opened.route === "auto", "changing the route warns first");
  await press(named("Change route"));
  await sleep(2500);
  check((await dac()).opened.route === "usb" && !(await playing()) && (await card.innerText()).includes("own USB driver"), "Dreepy's driver is forced, the song waiting paused");
  await into(route);
  await shot("dac-5-route");
  await page.evaluate(() => ((window as any).__usb.dacs[0].formats = []));
  await route.selectOption("mixer");
  await still();
  await press(named("Change route"));
  await sleep(3500);
  check((await dac()).opened.route === "mixer" && (await dac()).asked === null && (await card.innerText()).includes("Playing the normal way"), "a forced route that cannot be used plays the normal way, and says why");
  await into(card);
  await shot("dac-6-forced");
  await route.selectOption("auto");
  await still();
  await press(named("Change route"));
  await sleep(1000);
  await press(pure);
  await sleep(500);
  await flip();
  await sleep(800);
  await leave();
  noise = null;

  // the Atmos song: its mark, the view, the Isolation tab
  await openList("Songs");
  await page.evaluate(() => (document.querySelector("section[aria-label=Songs] .view")!.scrollTop = 0));
  await tap(button("Search"));
  await page.locator("input[aria-label=Search]").fill("lifecycle");
  await sleep(500);
  await shot("33-search");
  await page.keyboard.press("Escape");
  await page.evaluate(() => { const v = document.querySelector("section[aria-label=Songs] .view")!; v.scrollTop = v.scrollHeight; });
  await sleep(300);
  // the list draws the rows of a new place a frame after the scroll: looking sooner, the search ran past the one it was after
  for (let i = 0; i < 40 && !(await page.locator("section[aria-label=Songs] .row", { hasText: "Lifecycle" }).count()); i++) await page.evaluate(() => new Promise<void>((drawn) => { document.querySelector("section[aria-label=Songs] .view")!.scrollTop -= 500; requestAnimationFrame(() => requestAnimationFrame(() => drawn())); }));
  const atmos = page.locator("section[aria-label=Songs] .row", { hasText: "Lifecycle" });
  await atmos.scrollIntoViewIfNeeded();
  await atmos.tap();
  await sleep(2500);
  const wav = spatial.find((r) => r.fromServiceWorker() && r.status() < 300);
  check(!!wav, "the Atmos song plays from the service worker's WAV", spatial.map((r) => r.status()).join());
  const head = wav && await page.evaluate(async (url) => {
    const res = await fetch(url, { headers: { range: "bytes=0-400043" } });
    const b = new Uint8Array(await res.arrayBuffer());
    return { render: res.headers.get("x-spatial-render"), riff: String.fromCharCode(...b.subarray(0, 4)), sound: new Float32Array(b.buffer.slice(44)).some((x) => x !== 0) };
  }, wav.url());
  check(!!head && head.riff === "RIFF" && head.sound, "OpenJOC (WASM) decodes it there", JSON.stringify(head));
  await tap(".minibar .what");
  await still();
  await shot("34-now-atmos");
  await nowMenu("More", "Visualiser");
  await sleep(3000);
  await shot("35-visualiser");
  await tap(".now .spatial " + button("Back"));
  await still();
  check(await now(), "Back leaves the visualiser for Now Playing");
  await nowMenu("More", "Visualiser");
  await sleep(900);
  await page.getByRole("button", { name: "Isolate" }).tap();
  await still(); await sleep(500);
  check((await now()) && (await visible(".queue [role=tab][aria-selected=true]")) && !(await visible(".shell > .now > .spatial")), "the visualiser's Isolate button opens the Isolation tab");
  await tap(`.now ${button("Show cover")}`);
  await still();
  await tap(`.now ${button("Queue")}`);
  await still();
  await page.getByRole("tab", { name: "Isolation" }).tap().catch(() => {});
  await sleep(1500);
  await shot("36-isolation");

  await tap(`.now ${button("Show cover")}`);
  await still();
  await tap(`.now ${button("Collapse")}`);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await tap(".minibar .what");
  await sleep(80);
  check((await now()) && (await nowY()) === 0, "reduced motion: Now Playing is simply there");
  check(await page.evaluate(() => (window as any).__media.some((m: any) => m.method === "update" && m.state === "playing")), "the media controls are told what plays");
} catch (e) {
  check(false, "the run", (e as Error).message);
  await shot("zz-failed");
} finally {
  for (const e of new Set(errors)) console.log(e);
  console.log(failed ? `${failed} checks failed` : "all checks passed", `(${errors.length} console errors and warnings)`);
  await browser.close();
  server.stop(true);
  scan.done();
  rmSync(classes, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
