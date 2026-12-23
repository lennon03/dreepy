// `bun run build:android && bun scripts/e2e-android-scan.ts`
// The Android app's song discovery in Chromium, with Folders, the media index (SongIndex) and the native tag reader (MediaScan: the
// app's Java, run here) faked: permission refused, an index that disagrees with a file, a song pressed before its file was read, the
// web reader where the native one gives up, the scan report, and a scan cut off by closing the app. Needs `playwright`, Chromium
// (BROWSER=<path>), ffmpeg and a JDK. The files are silent and the browser is muted.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakeScan } from "./fake-scan";

const APP = join(import.meta.dir, "..", "dist", "android");
const req = createRequire(import.meta.url);
let chromium: any;
for (const p of [undefined, "/opt/node-tools/node_modules", "/opt/node22/lib/node_modules"]) { try { chromium = req(p ? req.resolve("playwright", { paths: [p] }) : "playwright").chromium; break; } catch {} }
if (!chromium) throw new Error("playwright is not installed");
if (!existsSync(join(APP, "app.js"))) throw new Error("run `bun run build:android` first");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// six songs whose tags say "Real NN" and a gain of -9 dB; the index calls them "Quick NN" and knows the last one by a wrong size
const LIB = mkdtempSync(join(tmpdir(), "dreepy-scan-"));
mkdirSync(join(LIB, "Album"));
const names = [1, 2, 3, 4, 5, 6].map((n) => `0${n}.flac`);
for (const [i, name] of names.entries())
  execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "anullsrc=r=8000:cl=stereo", "-t", "20", "-metadata", `title=Real 0${i + 1}`, "-metadata", "artist=Someone", "-metadata", "REPLAYGAIN_TRACK_GAIN=-9.0 dB", join(LIB, "Album", name)]);
const scan = fakeScan(LIB);
const stat = (name: string) => statSync(join(LIB, "Album", name));
const entries = (id: string) => id === "primary:Music"
  ? [{ id: "primary:Music/Album", uri: "Album", name: "Album", dir: true, size: 0, mtime: 0, mime: "" }]
  : names.map((name) => ({ id: `${id}/${name}`, uri: `Album/${name}`, name, dir: false, size: stat(name).size, mtime: Math.round(stat(name).mtimeMs), mime: "audio/flac" }));
const rows = names.map((name, i) => ({ path: `Album/${name}`, size: stat(name).size + (i === 5 ? 1 : 0), mtime: Math.floor(stat(name).mtimeMs / 1000), title: `Quick 0${i + 1}`, artist: "Someone", duration: 20_000 }));

// reads wait while `held`, except of the files let through
let held = false, granted = true, broken = "", unknown = "", fileRequests = 0, nativeReads = 0;
const through = new Set<string>(), asked: boolean[] = [];
let waiting: (() => void)[] = [];
const release = (path?: string) => { if (path) through.add(path); else held = false; for (const w of waiting.splice(0)) w(); };
const server = Bun.serve({
  port: 0, hostname: "127.0.0.1", idleTimeout: 120,
  async fetch(r) {
    const p = decodeURIComponent(new URL(r.url).pathname);
    if (p === "/_dreepy_cover") return scan.cover(new URL(r.url));
    if (p.startsWith("/_file/")) {
      const path = p.slice("/_file/".length);
      fileRequests++;
      while (held && !through.has(path)) await new Promise<void>((done) => waiting.push(done));
      if (path === broken) return new Response("gone", { status: 500 });
      const f = Bun.file(join(LIB, path)), m = r.headers.get("range")?.match(/bytes=(\d+)-(\d*)/);
      if (!m) return new Response(f);
      const from = Number(m[1]), to = Math.min(f.size, m[2] ? Number(m[2]) + 1 : f.size);
      return new Response(f.slice(from, to), { status: 206, headers: { "content-range": `bytes ${from}-${to - 1}/${f.size}` } });
    }
    const f = Bun.file(join(APP, p === "/" || !/\.\w+$/.test(p) ? "index.html" : p.slice(1)));
    return (await f.exists()) ? new Response(f, { headers: { "cache-control": "no-store" } }) : new Response("not found", { status: 404 });
  },
});

function bridge() {
  const w = window as any;
  const methods = (names: string[]) => [...names.map((name) => ({ name, rtype: "promise" })), { name: "addListener", rtype: "callback" }, { name: "removeListener", rtype: "promise" }];
  // what was asked to play, and every value a gain was given
  w.__plays = []; w.__gains = [];
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () { w.__plays.push(this.currentSrc || this.src); return play.call(this); };
  const value = Object.getOwnPropertyDescriptor(AudioParam.prototype, "value")!;
  Object.defineProperty(AudioParam.prototype, "value", { ...value, set(v: number) { w.__gains.push(v); value.set!.call(this, v); } });
  for (const m of ["setValueAtTime", "setTargetAtTime", "linearRampToValueAtTime"] as const) {
    const was = AudioParam.prototype[m] as any;
    (AudioParam.prototype as any)[m] = function (v: number, ...rest: unknown[]) { w.__gains.push(v); return was.call(this, v, ...rest); };
  }
  w.androidBridge = {};
  w.Capacitor = {
    PluginHeaders: [{ name: "Folders", methods: methods(["pick", "list", "check", "release"]) }, { name: "SongIndex", methods: methods(["songs"]) }, { name: "MediaScan", methods: methods(["tags", "wave", "stats"]) }, { name: "MediaControls", methods: methods(["update", "artwork"]) }, { name: "PhoneVolume", methods: methods(["read"]) }, { name: "UsbOutput", methods: methods(["devices", "open", "close", "status", "permit", "volume"]) }],
    convertFileSrc: (uri: string) => "/_file/" + uri.split("/").map(encodeURIComponent).join("/"),
    async nativePromise(plugin: string, method: string, o: any) {
      if (plugin === "Folders") {
        if (method === "pick") return { tree: "tree", id: "primary:Music", name: "Music" };
        if (method === "list") return { entries: await w.__list(o.id) };
        return { granted: true };
      }
      if (plugin === "SongIndex") return await w.__songs(o.ask);
      if (plugin === "MediaScan") return method === "tags" ? await w.__tags(o.files) : method === "stats" ? { made: 0, none: 0, ms: 0 } : {};
      if (plugin === "PhoneVolume") return { available: false };
      if (plugin === "UsbOutput") return { sdk: 34, devices: [] };
      return {};
    },
    nativeCallback: () => Promise.resolve("1"),
  };
}

const exe = process.env.BROWSER ?? ["/usr/bin/google-chrome", "/opt/pw-browsers/chromium"].find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath: exe, args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required", "--no-sandbox"] });
let failed = 0;
const errors: string[] = [];
const check = (ok: boolean, what: string, extra: unknown = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${what}${extra === "" ? "" : "  " + extra}`); if (!ok) failed++; };
/** A new install: its own storage. */
async function install() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36" });
  const page = await ctx.newPage();
  page.on("pageerror", (e: Error) => errors.push(e.message));
  page.on("console", (m: any) => { if (m.type() === "error") errors.push(m.text()); });
  await page.exposeFunction("__list", entries);
  await page.exposeFunction("__songs", (ask: boolean) => { asked.push(ask); return granted ? { songs: rows, state: "granted" } : { songs: [], state: "denied" }; });
  // the native reader: it waits like a read, and gives nothing for a file it cannot take
  await page.exposeFunction("__tags", async (files: { uri: string }[]) => {
    while (held && !files.every((f) => through.has(f.uri))) await new Promise<void>((done) => waiting.push(done));
    nativeReads += files.length;
    const { results } = scan.tags(files);
    return { results: results.map((r, i) => (files[i]!.uri === broken || files[i]!.uri === unknown ? null : r)) };
  });
  await page.addInitScript(bridge);
  await page.goto(`http://127.0.0.1:${server.port}/`);
  await page.getByText("No music yet.").waitFor();
  return { ctx, page };
}
/** The empty library leads to Library settings, which has the button; the phone's back button then returns. */
async function add(page: any) {
  await page.getByRole("button", { name: "Add Folders" }).tap();
  await page.locator(".page").getByRole("button", { name: /Add Folder/i }).first().tap();
  await sleep(500);
  await page.evaluate(() => (window as any).dreepyBack());
  await page.evaluate(() => (window as any).dreepyBack());
  await sleep(700);
  // the songs are a tap from the library's front page, which is remembered
  await page.locator(".library .view-row", { hasText: "All songs" }).tap({ timeout: 8000 });
}
const stored = (page: any): Promise<{ title: string; unread?: boolean; trackGainDb: number | null }[]> => page.evaluate(() => new Promise((done, fail) => {
  const open = indexedDB.open("dreepy");
  open.onerror = () => fail(open.error);
  open.onsuccess = () => { const all = open.result.transaction("tracks").objectStore("tracks").getAll(); all.onsuccess = () => { open.result.close(); done(all.result); }; };
}));
const titles = async (page: any) => (await stored(page)).map((t) => t.title).sort();
const until = async (what: () => Promise<boolean>, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await what()) return true; return false; };
const shown = (page: any, text: string) => page.locator("section[aria-label=Songs]").getByText(text, { exact: true }).first();
const REAL = names.map((_, i) => `Real 0${i + 1}`), NAMED = names.map((n) => n.slice(0, -5)), QUICK = ["06", ...names.slice(0, 5).map((_, i) => `Quick 0${i + 1}`)];
const report = (page: any) => page.evaluate(() => JSON.parse(localStorage.getItem("dreepy.scanReport")!)?.folders[0]);

try {
  { // permission refused: every song is listed by its file name at once
    granted = false; held = true; asked.length = 0; through.clear(); unknown = "Album/02.flac";
    const { ctx, page } = await install();
    await add(page);
    await shown(page, "04").waitFor({ timeout: 8000 });
    check(String(await titles(page)) === String(NAMED), "refused: all six are listed by name before any file is read", await titles(page));
    fileRequests = 0;
    release();
    check(await until(async () => String(await titles(page)) === String(REAL)), "refused: all six are read", await titles(page));
    await until(async () => !!(await report(page)));
    const r = await report(page);
    check(r.found === 6 && r.native === 5 && r.web === 1 && r.index.state === "denied" && r.index.matched === 0 && !r.failed.length, "the report: found, refused, five read natively and one by the web reader", JSON.stringify(r));
    check(fileRequests > 0 && fileRequests <= 2, "only the file the native reader gave up on is read over the bridge", fileRequests);
    unknown = "";
    await ctx.close();
  }
  { // granted
    granted = true; held = true; asked.length = 0; through.clear();
    const { ctx, page } = await install();
    await add(page);
    await shown(page, "Quick 05").waitFor({ timeout: 8000 });
    await until(async () => String(await titles(page)) === String(QUICK));
    check(String(await titles(page)) === String(QUICK), "all six are listed at once: five with the index's tags, the one it has wrong by name", await titles(page));
    check(asked[0] === true, "adding a folder may ask for the permission");
    await shown(page, "Quick 05").tap(); // not among the four being read
    await sleep(800);
    check((await page.evaluate(() => (window as any).__plays.filter((s: string) => s.startsWith("blob:")).length)) === 0, "a song whose file is not read does not play");
    release("Album/05.flac");
    check(await until(() => page.evaluate(() => (window as any).__plays.some((s: string) => s.startsWith("blob:")))), "it plays once it is read");
    const five = (await stored(page)).find((t) => t.title === "Real 05");
    check(!!five && !five.unread && five.trackGainDb === -9, "with the file's own tags and gain");
    // -9 dB is 0.355; the fallback for a song without a gain (-8 dB) would be 0.398
    const gains: number[] = await page.evaluate(() => (window as any).__gains);
    check(gains.some((v) => Math.abs(v - 10 ** (-9 / 20)) < 0.001), "the gain the chain is given is the file's", gains.filter((v) => v > 0.2 && v < 0.6).slice(-4));
    release();
    check(await until(async () => String(await titles(page)) === String(REAL)), "then every file is read", await titles(page));
    check((await stored(page)).every((t) => !t.unread && t.trackGainDb === -9), "and none is left unread");
    await until(async () => !!(await report(page)));
    const r = await report(page);
    check(r.index.matched === 5 && r.index.rows === 6 && r.native + r.unchanged === 6 && r.web === 0, "the report: five of six matched in the index", JSON.stringify(r));
    await ctx.close();
  }
  { // closed in the middle of the scan
    held = true; asked.length = 0; through.clear();
    const { ctx, page } = await install();
    await add(page);
    await shown(page, "Quick 01").waitFor({ timeout: 8000 });
    asked.length = 0;
    await page.reload();
    await shown(page, "Quick 01").waitFor({ timeout: 8000 });
    release();
    check(await until(async () => String(await titles(page)) === String(REAL)), "closed and opened again, the unread songs are read", await titles(page));
    check((await stored(page)).every((t) => !t.unread) && asked.every((a) => !a), "without asking for the permission at launch", asked);
    await ctx.close();
  }
  { // a scan cut off, and one of its files cannot be read when it goes on
    held = true; through.clear();
    const { ctx, page } = await install();
    await add(page);
    await shown(page, "Quick 01").waitFor({ timeout: 8000 });
    broken = "Album/03.flac";
    await page.reload();
    await shown(page, "Quick 01").waitFor({ timeout: 8000 });
    release();
    check(await until(async () => (await stored(page)).some((t: any) => t.unreadable)), "a listed file that cannot be read is marked", await titles(page));
    await sleep(800);
    fileRequests = nativeReads = 0;
    await page.reload();
    await shown(page, "Real 01").waitFor({ timeout: 8000 });
    await sleep(1000);
    check(fileRequests === 0 && nativeReads === 0, "and does not start a scan at the next launch", `${fileRequests} ${nativeReads}`);
    broken = "";
    await ctx.close();
  }
  { // lyrics: a song lrclib.net has nothing for is not asked about again
    held = false; through.clear();
    const { ctx, page } = await install();
    let searches = 0;
    await page.route("https://lrclib.net/**", (r: any) => {
      searches++;
      const list = r.request().url().includes("/search");
      return r.fulfill({ status: list ? 200 : 404, headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: list ? "[]" : "{}" });
    });
    await add(page);
    await until(async () => String(await titles(page)) === String(REAL));
    const open = async () => {
      await shown(page, "Real 01").tap();
      await page.getByRole("button", { name: /Now Playing/i }).first().tap();
      await sleep(700);
      await page.getByRole("button", { name: "Lyrics", exact: true }).tap();
    };
    await open();
    await page.getByRole("button", { name: "Look up online" }).tap();
    check(await until(async () => (await stored(page)).some((t: any) => t.webMiss)), "a song without lyrics online is remembered", searches);
    const once = searches;
    await page.reload();
    await open();
    await page.getByText("No lyrics found").first().waitFor({ timeout: 8000 });
    await sleep(800);
    check(once === 2 && searches === once, "and is not asked about again after the app was closed", `${once} then ${searches}`);
    await ctx.close();
  }
  // the reload cuts off reads that were waiting, which is no error of the app's
  check(!errors.filter((e) => !/Failed to fetch|ERR_ABORTED|status of (500|404)/.test(e)).length, "no errors", errors);
} finally {
  release();
  await browser.close();
  server.stop(true);
  scan.done();
  rmSync(LIB, { recursive: true, force: true });
}
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);
