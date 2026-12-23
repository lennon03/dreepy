// `bun run build:pwa && bun run build:android && bun scripts/e2e-sync.ts [shotsDir]`
// Library sync end to end, in Chromium: the built website (served from 127.0.0.1, made "public" for the browser) talks to the
// phone's real server (SyncServer.java on this computer, over a temporary folder, its address made "local"), and the built
// phone app answers for it, its native plugins faked. The website's folder is the browser's private file system.
// Needs `playwright`, Chromium (BROWSER=<path>), ffmpeg and a JDK. Nothing is played.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { compileHarness, startHarness } from "../web/core/sync/harness";

const ROOT = join(import.meta.dir, "..");
const [shots = null] = process.argv.slice(2);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const req = createRequire(import.meta.url);
let chromium: any;
for (const p of [undefined, "/opt/node-tools/node_modules", "/opt/node22/lib/node_modules"]) { try { chromium = req(p ? req.resolve("playwright", { paths: [p] }) : "playwright").chromium; break; } catch {} }
if (!chromium) throw new Error("playwright is not installed");
for (const d of ["pwa", "android"]) if (!existsSync(join(ROOT, "dist", d, "app.js"))) throw new Error("run build:pwa and build:android first");
if (shots) mkdirSync(shots, { recursive: true });

// ---------- the two libraries: silent songs, a second each ----------
const work = mkdtempSync(join(tmpdir(), "dreepy-e2e-sync-"));
const PHONE = join(work, "phone"), WEB = join(work, "web");
function song(root: string, path: string, title: string, seconds = 1) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "anullsrc=r=8000:cl=stereo", "-t", String(seconds), "-metadata", `title=${title}`, "-metadata", "artist=Orla Quint", "-metadata", "REPLAYGAIN_TRACK_GAIN=-3 dB", join(root, path)]);
}
const text = (root: string, path: string, data: string) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), data); };
for (const r of [PHONE, WEB]) { song(r, "Shared/Same.flac", "Same"); text(r, "Shared/Clash.lrc", "[00:00.00]Salt on the window\n"); }
execFileSync("cp", [join(PHONE, "Shared/Same.flac"), join(WEB, "Shared/Same.flac")]);
song(PHONE, "Shared/Clash.flac", "Clash, the phone's take", 2);
song(WEB, "Shared/Clash.flac", "Clash, remastered on the computer", 3);
song(PHONE, "Night Harbour/01 Lantern.flac", "Lantern");
song(PHONE, "Night Harbour/02 Copper Tide.flac", "Copper Tide");
text(PHONE, "Night Harbour/01 Lantern.lrc", "[00:00.00]Lanterns down the pier\n");
text(PHONE, "Night Harbour/cover.jpg", "not really a picture");
song(WEB, "Glass Meadow/01 Moth.flac", "Moth");
song(WEB, "Glass Meadow/02 Citrus.flac", "Citrus");

const walk = (root: string, at = ""): string[] => readdirSync(join(root, at), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(root, at + e.name + "/") : [at + e.name]));
const hash = (data: Buffer | Uint8Array) => createHash("sha256").update(data).digest("hex").slice(0, 12);
const phoneFiles = () => Object.fromEntries(walk(PHONE).sort().map((p) => [p, hash(readFileSync(join(PHONE, p)))]));

// ---------- servers ----------
const site = (dir: string, files: string | null) => Bun.serve({
  port: 0, hostname: "127.0.0.1",
  async fetch(r) {
    const p = decodeURIComponent(new URL(r.url).pathname);
    if (files && p.startsWith("/_file/")) {
      const f = Bun.file(join(files, p.slice("/_file/".length)));
      const m = r.headers.get("range")?.match(/bytes=(\d+)-(\d*)/);
      if (!m) return new Response(f);
      const from = Number(m[1]), to = Math.min(f.size, m[2] ? Number(m[2]) + 1 : f.size);
      return new Response(f.slice(from, to), { status: 206, headers: { "content-range": `bytes ${from}-${to - 1}/${f.size}` } });
    }
    if (p.startsWith("/_fixture/")) return new Response(Bun.file(join(WEB, p.slice("/_fixture/".length))));
    const f = Bun.file(join(ROOT, "dist", dir, p === "/" || !/\.\w+$/.test(p) ? "index.html" : p.slice(1)));
    return (await f.exists()) ? new Response(f, { headers: { "cache-control": "no-store" } }) : new Response("not found", { status: 404 });
  },
});
const web = site("pwa", null), app = site("android", PHONE);
const WEBSITE = `http://127.0.0.1:${web.port}`;

const classes = compileHarness();
let phonePage: any;
const waiting = new Map<number, (body: string) => void>();
let asked = 0;
const event = (e: unknown) => phonePage?.evaluate((e: unknown) => (window as any).__sync?.(e), e);
const server = await startHarness(classes, PHONE, (name, body) => new Promise((resolve) => { waiting.set(++asked, resolve); void event({ type: "request", id: asked, name, body }); }), false, (what, value) => void event(what === "code" ? { type: "code", code: value } : { type: "file", path: value }));
const PHONE_AT = `127.0.0.1:${server.state.port}`;
// the same folder as a phone that was only allowed to read it
const readonly = await startHarness(classes, PHONE, (name, body) => new Promise((resolve) => { waiting.set(++asked, resolve); void event({ type: "request", id: asked, name, body }); }), true);
const READONLY_AT = `127.0.0.1:${readonly.state.port}`;

// ---------- the browser ----------
const exe = process.env.BROWSER ?? ["/usr/bin/google-chrome", "/opt/pw-browsers/chromium"].find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath: exe, args: ["--mute-audio", "--no-sandbox", `--ip-address-space-overrides=127.0.0.1:${web.port}=public,${PHONE_AT}=local,${READONLY_AT}=local`] });
const errors: string[] = [];
const watch = (page: any, who: string) => {
  page.on("pageerror", (e: Error) => errors.push(`${who} pageerror: ${e.message}`));
  page.on("console", (m: any) => { if (m.type() === "error") errors.push(`${who}: ${m.text()}`); });
};

// ---------- the phone ----------
const listing = (id: string) => readdirSync(join(PHONE, id)).map((name) => {
  const rel = id ? `${id}/${name}` : name, s = statSync(join(PHONE, rel));
  return { id: rel, uri: rel, name, dir: s.isDirectory(), size: s.size, mtime: Math.round(s.mtimeMs), mime: name.endsWith(".flac") ? "audio/flac" : "" };
});
function bridge(port: number) {
  const w = window as any;
  w.__writable = false;
  const methods = (names: string[]) => [...names.map((name) => ({ name, rtype: "promise" })), { name: "addListener", rtype: "callback" }, { name: "removeListener", rtype: "promise" }];
  w.androidBridge = {};
  w.Capacitor = {
    PluginHeaders: [{ name: "Folders", methods: methods(["pick", "list", "check", "release"]) }, { name: "MediaControls", methods: methods(["update", "artwork"]) }, { name: "PhoneVolume", methods: methods(["read"]) },
      { name: "Sync", methods: methods(["start", "stop", "reply", "writable", "allowWrite"]) }, { name: "UsbOutput", methods: methods(["devices", "close"]) }],
    convertFileSrc: (uri: string) => "/_file/" + uri.split("/").map(encodeURIComponent).join("/"),
    async nativePromise(plugin: string, method: string, o: any) {
      if (plugin === "Folders") return method === "pick" ? { tree: "tree", id: "", name: "Music" } : method === "list" ? { entries: await w.__list(o.id) } : method === "check" ? { granted: true } : {};
      if (plugin === "UsbOutput") return { sdk: 34, devices: [] };
      if (plugin === "PhoneVolume") return { available: true, db: -20, scalar: 0.4, muted: false, minDb: -58, maxDb: 0 };
      if (plugin === "Sync") {
        if (method === "start") { setTimeout(async () => w.__sync?.({ type: "code", code: await w.__code() })); return { address: "127.0.0.1", port, writable: w.__writable }; }
        if (method === "reply") await w.__reply(o);
        if (method === "allowWrite") return { writable: (w.__writable = true) };
      }
      return {};
    },
    nativeCallback(p: string, _m: string, _o: any, cb: (e: unknown) => void) { if (p === "Sync") w.__sync = cb; return Promise.resolve("1"); },
  };
}
const phoneContext = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36" });
phonePage = await phoneContext.newPage();
watch(phonePage, "phone");
await phonePage.exposeFunction("__list", listing);
await phonePage.exposeFunction("__code", () => server.state.code);
await phonePage.exposeFunction("__reply", (o: { id: number; body?: string; error?: string }) => { waiting.get(o.id)?.(o.body ?? ""); });
await phonePage.addInitScript(bridge, server.state.port);

// ---------- the computer ----------
const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
await context.grantPermissions(["local-network-access"], { origin: WEBSITE });
const page = await context.newPage();
watch(page, "web");
await page.addInitScript(() => {
  localStorage.setItem("dreepy:tour-done", "1");
  (window as any).showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle("Music", { create: true });
});

/** The computer's folder, path -> hash. */
const webFiles = (): Promise<Record<string, string>> => page.evaluate(async () => {
  const out: Record<string, string> = {};
  const go = async (dir: any, at: string) => {
    for await (const h of dir.values()) {
      if (h.kind === "directory") await go(h, at + h.name + "/");
      else out[at + h.name] = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await (await h.getFile()).arrayBuffer())), (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 12);
    }
  };
  await go(await (await navigator.storage.getDirectory()).getDirectoryHandle("Music"), "");
  return Object.fromEntries(Object.entries(out).sort());
});
const putWeb = (path: string) => page.evaluate(async (path: string) => {
  let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle("Music", { create: true });
  const parts = path.split("/"), name = parts.pop()!;
  for (const p of parts) dir = await dir.getDirectoryHandle(p, { create: true });
  const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await w.write(await (await fetch("/_fixture/" + path.split("/").map(encodeURIComponent).join("/"))).blob());
  await w.close();
}, path);

/** Playlists by song title, written into the library's store as the app would keep them. */
const makeLists = (p: any, lists: Record<string, string[]>) => p.evaluate(async (lists: Record<string, string[]>) => {
  const db = await new Promise<IDBDatabase>((r) => { const q = indexedDB.open("dreepy"); q.onsuccess = () => r(q.result); });
  const all = (s: string) => new Promise<any[]>((r) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => r(q.result); });
  const tracks = await all("tracks"), have = await all("playlists");
  const tx = db.transaction("playlists", "readwrite");
  for (const [name, titles] of Object.entries(lists)) tx.objectStore("playlists").put({ ...have.find((x) => x.name === name), name, trackIds: titles.map((t) => tracks.find((x) => x.title === t).id) });
  await new Promise((r) => (tx.oncomplete = r));
}, lists);
/** The playlists of a device, as song paths. */
const readLists = (p: any): Promise<Record<string, string[]>> => p.evaluate(async () => {
  const db = await new Promise<IDBDatabase>((r) => { const q = indexedDB.open("dreepy"); q.onsuccess = () => r(q.result); });
  const all = (s: string) => new Promise<any[]>((r) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => r(q.result); });
  const tracks = await all("tracks");
  return Object.fromEntries((await all("playlists")).map((l) => [l.name, l.trackIds.map((id: number) => tracks.find((t) => t.id === id)?.path)]));
});

let failed = 0;
const check = (ok: boolean, what: string, extra: unknown = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${what}${extra === "" ? "" : "  " + extra}`); if (!ok) failed++; };
const shot = async (p: any, name: string) => { if (shots) await p.screenshot({ path: join(shots, name + ".png") }); };
const dialog = page.locator("dialog.sync");
const dialogText = () => dialog.innerText();
const button = (name: string) => dialog.getByRole("button", { name, exact: true });
async function openDialog() {
  if (await dialog.isVisible()) await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Sync with phone", exact: true }).click();
  await dialog.locator("form").waitFor();
}
async function connect(code = server.state.code, address = PHONE_AT) {
  await openDialog();
  await dialog.getByLabel("Phone's address").fill(address);
  await dialog.getByLabel("Code").fill(code);
  await button("Connect").click();
  await page.waitForFunction(() => { const d = document.querySelector("dialog.sync")!; return d.querySelector(".problem") || d.querySelector(".counts"); }, null, { timeout: 60000 });
}
/** The website's library settings: a row of its Sound page. */
const webLibrarySettings = async () => {
  await page.locator("footer [data-nav=settings]").click();
  await page.locator(".sound .list button.row", { hasText: "Library" }).click();
};
const openPhoneSync = async () => {
  while (await phonePage.evaluate(() => (window as any).dreepyBack())) await sleep(600); // the app comes back where it was
  await phonePage.locator("button[aria-label=More]").first().tap();
  await phonePage.getByRole("menuitem", { name: "Settings" }).tap();
  await sleep(700);
  await phonePage.locator(".page .list button.row", { hasText: "Library" }).tap();
  await sleep(700);
  await phonePage.locator(".page").getByRole("button", { name: "Open", exact: true }).tap();
  await phonePage.locator(".page dd.code").waitFor();
  await sleep(600);
};

try {
  // ---------- set up both libraries ----------
  await phonePage.goto(`http://127.0.0.1:${app.port}/`);
  await phonePage.getByText("No music yet.").waitFor();
  await phonePage.getByRole("button", { name: "Add Folders" }).tap();
  await phonePage.locator(".page").getByRole("button", { name: /Add Folder/i }).first().tap();
  await phonePage.getByText("4 tracks in the library.").waitFor({ timeout: 60000 });
  await makeLists(phonePage, { Drive: ["Lantern", "Same"], "Phone mix": ["Copper Tide"], "Liked Songs": ["Lantern"] });
  await phonePage.reload();
  await sleep(1500);

  await page.goto(`${WEBSITE}/player`);
  await sleep(1500);
  for (const p of walk(WEB)) await putWeb(p);
  await webLibrarySettings();
  await page.getByRole("button", { name: "Add Folders" }).click();
  await page.getByText("4 tracks in the library.").waitFor({ timeout: 60000 });
  await makeLists(page, { Drive: ["Moth", "Same"], "Liked Songs": ["Moth"] });
  await page.reload();
  await sleep(1500);
  if (!(await page.getByRole("button", { name: "Sync with phone", exact: true }).isVisible())) {
    await webLibrarySettings();
  }
  await shot(page, "sync-web-settings");

  // ---------- the phone's screen ----------
  await openPhoneSync();
  check((await phonePage.locator(".page dd.address").innerText()) === PHONE_AT, "the phone shows its address and code");
  check((await phonePage.locator(".page dd.code").innerText()).replace(/\D/g, "") === server.state.code, "the code is the server's");
  await shot(phonePage, "sync-phone-readonly");

  // ---------- failures, said plainly ----------
  const wrong = server.state.code === "111111" ? "222222" : "111111";
  await connect(wrong);
  check((await dialogText()).includes("Wrong code"), "a wrong code is said");
  await shot(page, "sync-web-wrong-code");
  await connect(undefined, "127.0.0.1:9");
  check((await dialogText()).includes("Could not reach the phone") && (await dialogText()).includes("Guest"), "an unreachable phone is said");
  await connect(undefined, "8.8.8.8");
  check((await dialogText()).includes("not an address of your network"), "an address outside the network is not tried");
  const cdp = await browser.newBrowserCDPSession();
  const id = (await (await context.newCDPSession(page)).send("Target.getTargetInfo")).targetInfo.browserContextId;
  const permit = async (setting: string) => { for (const name of ["local-network-access", "local-network", "loopback-network"]) await cdp.send("Browser.setPermission", { permission: { name }, setting, origin: WEBSITE, browserContextId: id }).catch(() => {}); };
  await permit("denied");
  await connect();
  check((await dialogText()).includes("does not let the page reach your local network"), "a refused permission is said", (await dialogText()).replace(/\s+/g, " "));
  await shot(page, "sync-web-permission");
  await permit("granted");
  await page.evaluate(() => { const p = (window as any).FileSystemDirectoryHandle.prototype; (window as any).__ask = p.requestPermission; p.requestPermission = async () => "denied"; });
  await openDialog();
  await dialog.getByLabel("Phone's address").fill(PHONE_AT);
  await dialog.getByLabel("Code").fill(server.state.code);
  await button("Connect").click();
  await sleep(500);
  check((await dialogText()).includes("may not add files"), "a refused folder is said");
  await page.evaluate(() => { (window as any).FileSystemDirectoryHandle.prototype.requestPermission = (window as any).__ask; });

  // ---------- read only, then allowed ----------
  await connect(readonly.state.code, READONLY_AT);
  check((await dialogText()).includes("has not allowed changes") && /To the phone\s+Nothing/.test(await dialogText()), "a phone that may only be read is said, and gets no songs", (await dialogText()).replace(/\s+/g, " "));
  await shot(page, "sync-web-readonly");
  await button("Cancel").click();
  // (the harness decides what may be written; the screen's own button is what is tried here)
  await phonePage.locator(".page").getByRole("button", { name: "Allow changes" }).tap();
  await sleep(800);
  check(!(await phonePage.getByRole("button", { name: "Allow changes" }).count()), "Allow changes gets write access");
  await shot(phonePage, "sync-phone-screen");

  // ---------- the preview ----------
  await connect();
  const preview = await dialogText();
  check(preview.includes("1 file differs") && preview.includes("1 playlist differs"), "the preview lists the conflicts", preview.match(/.*differs?/g)?.join(" / "));
  check(/To the phone\s+3 songs/.test(preview) && /To this computer\s+3 songs, 2 lyric or cover files/.test(preview), "and counts what goes each way", preview.match(/To (the|this)[\s\S]*?\n.*\n/g)?.join(" | ").replace(/\n/g, " "));
  check(await dialog.locator(".seg button.on").allInnerTexts().then((t: string[]) => t.join() === "Keep both,Combine"), "the safe choices are preselected");
  await shot(page, "sync-web-conflicts");
  await button("Use phone's").first().click();
  await button("Sync").click();
  check((await dialogText()).includes("These are replaced"), "replacing is confirmed first");
  await shot(page, "sync-web-confirm");
  await button("Back").click();
  await button("Keep both").first().click();
  const before = { web: await webFiles(), phone: phoneFiles() };
  await button("Sync").click();
  await dialog.getByRole("button", { name: "Close" }).waitFor({ timeout: 60000 });
  await shot(page, "sync-web-summary");
  const summary = await dialogText();
  check(summary.startsWith("Sync with phone") && summary.includes("Done.") && !summary.includes("Stopped"), "it says what it did", summary.replace(/\s+/g, " "));
  await sleep(1500);
  const after = { web: await webFiles(), phone: phoneFiles() };
  check(Object.entries(before.web).every(([p, h]) => after.web[p] === h) && Object.entries(before.phone).every(([p, h]) => after.phone[p] === h), "nothing that was there changed");
  check(after.web["Shared/Clash (phone).flac"] === before.phone["Shared/Clash.flac"] && after.phone["Shared/Clash (web).flac"] === before.web["Shared/Clash.flac"], "both versions are on both, under a suffix");
  check(Object.keys(after.web).length === 10 && Object.keys(after.phone).length === 10, "every file is on both sides", Object.keys(after.phone).join(", "));
  const lists = { web: await readLists(page), phone: await readLists(phonePage) };
  check(lists.web.Drive!.join() === "Glass Meadow/01 Moth.flac,Shared/Same.flac,Night Harbour/01 Lantern.flac" && lists.phone.Drive!.join() === "Night Harbour/01 Lantern.flac,Shared/Same.flac,Glass Meadow/01 Moth.flac", "the playlist is combined, each in its order", JSON.stringify(lists));
  check(lists.web["Phone mix"]?.join() === "Night Harbour/02 Copper Tide.flac" && lists.web["Liked Songs"]!.length === 2 && lists.phone["Liked Songs"]!.length === 2, "the other playlist and the likes are on both");
  await phonePage.getByText(/Done\. \d+ files received/).waitFor({ timeout: 10000 }).catch(() => {});
  await shot(phonePage, "sync-phone-done");

  // ---------- again: nothing to do ----------
  await button("Close").click();
  await connect();
  check((await dialogText()).includes("Both are up to date"), "a second sync finds nothing", (await dialogText()).replace(/\s+/g, " "));
  await shot(page, "sync-web-uptodate");
  await button("Close").click();

  // ---------- broken off, both ways ----------
  const big = (root: string, path: string) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), Buffer.alloc(30 * 1024 * 1024, 7)); };
  const slow = await context.newCDPSession(page);
  await slow.send("Network.enable");
  for (const from of ["phone", "web"] as const) {
    const path = `Big/from the ${from}.wav`;
    big(from === "phone" ? PHONE : WEB, path);
    if (from === "web") await putWeb(path);
    await connect();
    await slow.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: 3e6, uploadThroughput: 3e6 });
    await button("Sync").click();
    await sleep(2500);
    if (from === "phone") await shot(page, "sync-web-progress");
    await button("Cancel").click();
    await dialog.getByRole("button", { name: "Close" }).waitFor({ timeout: 30000 });
    await slow.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await sleep(1500);
    const got = from === "phone" ? Object.keys(await webFiles()) : walk(PHONE);
    check((await dialogText()).includes("Stopped: Cancelled") && !got.includes(path) && !got.some((p) => /\.dreepy|before sync/.test(p)), `cancelled towards the ${from === "phone" ? "computer" : "phone"}: nothing half there`, got.filter((p) => p.startsWith("Big")).join());
    await button("Close").click();
    await connect();
    await button("Sync").click();
    await dialog.getByRole("button", { name: "Close" }).waitFor({ timeout: 60000 });
    const w = await webFiles(), ph = phoneFiles();
    check(!!w[path] && w[path] === ph[path], "and the next sync copies it whole");
    await button("Close").click();
  }

  // ---------- leaving the phone's screen ----------
  await phonePage.evaluate(() => (window as any).dreepyBack());
  await sleep(800);
  check(!(await phonePage.locator(".page dd.code").count()), "Back leaves the Sync screen");
} catch (e) {
  check(false, "the run", (e as Error).message);
  await shot(page, "sync-zz-web");
  await shot(phonePage, "sync-zz-phone");
} finally {
  // the failures that are tried on purpose are logged by the browser
  const unexpected = errors.filter((e) => !/ERR_|Failed to load resource|local network|loopback|CORS|permission/i.test(e));
  for (const e of new Set(unexpected)) console.log(e);
  console.log(failed ? `${failed} checks failed` : "all checks passed", `(${unexpected.length} unexpected console errors)`);
  await browser.close();
  await server.stop();
  await readonly.stop();
  web.stop(true); app.stop(true);
  rmSync(work, { recursive: true, force: true }); rmSync(classes, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
