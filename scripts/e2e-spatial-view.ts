// `bun run build:pwa && bun scripts/e2e-spatial-view.ts [--shots <dir>]`
// Checks the Spatial audio view in Chromium against the built PWA (dist/pwa), with the OpenJOC fixture as the song and a made WAV as the
// stereo one: it opens and closes from the badge, loads three.js only then, follows play, pause, seeks, render switches and song changes,
// and leaves nothing running behind. Needs `playwright` and Chrome like scripts/e2e-spatial.ts (BROWSER=<path>).
// --shots writes pictures instead. The fixture is nearly silent on every speaker but one, so there, and for the objects' coming and going,
// the server hands out a stand-in for the levels worker that sends MADE-UP levels, shaped like the measured songs in docs/next/VISUALISER.md. Nothing of it is in the app.
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { barsOf, Eye, METER } from "../web/player/spatial/layout";

const ROOT = join(import.meta.dir, ".."), PWA = join(ROOT, "dist", "pwa");
const args = process.argv.slice(2), at = args.indexOf("--shots"), shots = at >= 0 ? args[at + 1]! : null;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const req = createRequire(import.meta.url);
let chromium: any;
for (const p of [undefined, "/opt/node-tools/node_modules", "/opt/node22/lib/node_modules"]) { try { chromium = req(p ? req.resolve("playwright", { paths: [p] }) : "playwright").chromium; break; } catch {} }
if (!chromium) throw new Error("playwright is not installed");
if (!existsSync(join(PWA, "sw.js"))) throw new Error("run `bun run build:pwa` first");

/** The stand-in worker (sent as text). `song`: "money" or "pit". */
function standIn(song: string) {
  // dB of each speaker's share, and of each band in it
  const LEVEL = song === "money" ? [-4.7, -4.7, -21.5, -30, -8.9, -8.9, -20, -20, -23, -23, -23, -23] : [-5.3, -5.3, -4.7, -14.3, -21, -21, -22, -22, -26, -26, -44, -44];
  const LOW = [-9, -3, -5, -15, -20], WIDE = [-14, -7, -3, -9, -14], AIRY = [-26, -14, -8, -6, -4.5];
  const TILT = [LOW, LOW, WIDE, [0, -90, -90, -90, -90], WIDE, WIDE, song === "pit" ? AIRY : WIDE, song === "pit" ? AIRY : WIDE, AIRY, AIRY, AIRY, AIRY];
  const secs = 120, HOP = 768, SR = 48000, n = Math.floor((secs * SR) / HOP) + 1, units = Math.ceil((secs * SR) / 1536);
  const frames = new Uint8Array(n * 60);
  for (let f = 0; f < n; f++) {
    const t = (f * HOP) / SR;
    for (let c = 0; c < 12; c++) for (let b = 0; b < 5; b++) {
      const beat = (t * (b < 2 ? 2 : 4) + c * 0.13 * (c > 3 ? 1 : 0)) % 1, hit = 5 - 11 * beat, slow = 2.5 * Math.sin(t * (0.5 + 0.13 * b) + c * 1.7), grain = 2 * Math.sin(f * 1.3 + c * 5 + b * 11);
      frames[f * 60 + c * 5 + b] = Math.max(0, Math.min(255, Math.round((LEVEL[c]! + TILT[c]![b]! + hit + slow + grain - 33 + 100) / 0.4)));
    }
  }
  const P = [[0, 0, 0], [1, 0, 0], [0, 0, 0], [1, 0, 0], [0.5, 0, 0], [0, 0.5, 0], [1, 0.5, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1], [0.25, 0.5, 0.63], [0.62, 0.62, 0.38], [0.5, 0.35, 0.5]];
  const PAUSES = 14, NEVER = 15; // one is silent from 30 s to 40 s, one always
  const OBJECT = song === "money" ? [0, -1, -8, -10, -22, -20, -21, -5, -6, -24, -25, -26, -45, -14, -18] : [-2, -1, -12, -16, 0, -21, -23, -20, -22, -26, -25, -44, -46, -7, -15];
  // a sub-bass, a bass, an instrument, a voice, a shimmer and a mix, as Ear hears them (-1: a slide now and then)
  const EAR = [[170, 120, 60, 0, 0, 0, 0], [130, 170, 150, 60, 0, 60, 0], [60, 150, 170, 130, 60, 80, 0], [60, 140, 170, 140, 100, 70, -1], [0, 20, 60, 120, 170, 5, 0], [140, 165, 160, 140, 140, 10, 0]];
  self.onmessage = (e: MessageEvent) => {
    if (e.data.type !== "song") return;
    const job = e.data.job, objects: { au: number; records: Float64Array; levels: Uint8Array; ear: Uint8Array }[] = [];
    for (let au = 0; au < units; au++) {
      const r: number[] = [];
      if (au % 8 === 0) P.forEach((p, s) => r.push(s, au * 1536, 0, ...p, 1));
      // one of them goes round now and then, as in the one measured song with motion
      if (song === "pit" && au % 8 === 0) { const a = (au * 0.032) * 0.9; r.splice(13 * 7, 7, 13, au * 1536, 8 * 1536, 0.5 + 0.38 * Math.cos(a), 0.5 + 0.38 * Math.sin(a), 0.63, 1); }
      const levels = new Uint8Array(64), ear = new Uint8Array(112); // 2 halves of 16 objects: level, extent; then what the ear keeps: 5 bands, tone, slides
      for (let h = 0; h < 2; h++) P.forEach((_, s) => { const t = au * 0.032 + h * 0.016; if (s !== NEVER && !(s === PAUSES && t % 40 >= 30)) levels[(h * 16 + s) * 2] = Math.max(0, Math.round((OBJECT[s]! + 2.5 * Math.sin(t * (0.5 + 0.1 * s) + s) + 4 - 8 * ((t * (s % 3 ? 4 : 2) + s * 0.17) % 1) - 34 + 100) / 0.4)); });
      P.forEach((_, s) => { EAR[[1, 1, 2, 2, 3, 2, 2, 5, 5, 4, 4, 4, 4, 3, 0, 5][s]!]!.forEach((v, i) => { ear[s * 7 + i] = v < 0 ? au % 8 ? 0 : 1 : v; }); });
      objects.push({ au, records: new Float64Array(r), levels, ear });
    }
    (self as any).postMessage({ type: "song", job, samples: secs * SR, sampleRate: SR, units });
    (self as any).postMessage({ type: "data", job, first: 0, frames, objects });
  };
}
const three = "/" + readdirSync(PWA).find((f) => /^chunk-.*js$/.test(f) && readFileSync(join(PWA, f), "utf8").includes("THREE.WebGLRenderer"));
let song = "money", noThree = false, made = !!shots;
const server = Bun.serve({
  port: 0, hostname: "127.0.0.1",
  fetch(r) {
    const p = new URL(r.url).pathname;
    if (made && p === "/spatial-levels.js") return new Response(`(${standIn})(${JSON.stringify(song)})`, { headers: { "content-type": "text/javascript", "cache-control": "no-store" } });
    if (noThree && p === three) return new Response("not found", { status: 404 });
    const f = Bun.file(join(PWA, p === "/" || !/\.\w+$/.test(p) ? "index.html" : p.slice(1)));
    return f.size ? new Response(f, { headers: { "cache-control": "no-store" } }) : new Response("not found", { status: 404 });
  },
});
const base = `http://127.0.0.1:${server.port}`;
let failed = 0;
const check = (ok: boolean, what: string, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${what}${extra ? "  " + extra : ""}`); if (!ok) failed++; };
const exe = process.env.BROWSER ?? ["/usr/bin/google-chrome", "/opt/pw-browsers/chromium"].find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath: exe, args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required", "--no-sandbox"] });

/** A page with two spatial songs and a stereo one, the Tracks list open. */
async function open(width: number, height: number) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: shots ? 2 : 1 });
  const page = await ctx.newPage(), errors: string[] = [], asked: string[] = [];
  page.on("pageerror", (e: Error) => { errors.push(e.message); console.log("pageerror:", e.message); });
  page.on("console", (m: any) => { if (m.type() === "error" && !/404|ERR_/.test(m.text())) { errors.push(m.text()); console.log("console:", m.text()); } });
  ctx.on("request", (r: any) => asked.push(new URL(r.url()).pathname));
  await page.addInitScript(() => {
    localStorage.setItem("dreepy.heard", "1"); // straight to the player, not the first-run page
    const w = window as any, A = window.Audio;
    w.Audio = function (...a: unknown[]) { const el = new (A as any)(...a); w.__el = el; w.__stalls = 0; el.addEventListener("waiting", () => w.__stalls++); return el; };
    // what the view leaves behind: running level workers, live WebGL contexts, drawn frames
    w.__workers = 0; w.__clocks = 0;
    const W = window.Worker;
    w.Worker = class extends W {
      private mine: boolean;
      constructor(u: string | URL, o?: WorkerOptions) { super(u, o); this.mine = String(u).includes("spatial-levels"); if (this.mine) { w.__workers++; this.addEventListener("message", (e) => { if (e.data.type === "data") w.__data = (w.__data ?? 0) + 1; }); } }
      override terminate() { if (this.mine) w.__workers--; super.terminate(); }
    };
    // the head turner's node, to listen to what it puts out
    const N = window.AudioWorkletNode;
    w.AudioWorkletNode = class extends N { constructor(c: BaseAudioContext, n: string, o?: AudioWorkletNodeOptions) { super(c, n, o); if (n === "head-turn") w.__head = this; } };
    const get = HTMLCanvasElement.prototype.getContext;
    w.__gl = [];
    (HTMLCanvasElement.prototype as any).getContext = function (this: HTMLCanvasElement, kind: string, ...r: unknown[]) {
      const g = (get as any).call(this, kind, ...r);
      if (g && kind === "webgl2" && !w.__gl.includes(g)) { w.__gl.push(g); w.__draws ??= 0; const c = g.clear; g.clear = function (...a: unknown[]) { w.__draws++; return c.apply(g, a); }; }
      return g;
    };
  });
  await page.goto(base + "/player");
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20000 });
  const one = readFileSync(join(ROOT, "shared", "fixtures", "openjoc", "joc.lifecycle.ec3")), ec3 = Buffer.concat(Array.from({ length: 24 }, () => one));
  await page.evaluate(() => { const i = document.createElement("input"); i.type = "file"; i.id = "e2e-in"; document.body.append(i); });
  await page.setInputFiles("#e2e-in", { name: "song.ec3", buffer: ec3, mimeType: "application/octet-stream" });
  await page.evaluate(async (rich: boolean) => {
    const root = await navigator.storage.getDirectory();
    const put = async (name: string, data: Blob | ArrayBuffer) => { const h = await root.getFileHandle(name, { create: true }), w = await h.createWritable(); await w.write(data); await w.close(); return h; };
    const ec3 = await put("song.ec3", (document.getElementById("e2e-in") as HTMLInputElement).files![0]!);
    // 30 s of stereo: 120 Hz on the left, 9 kHz and quieter on the right
    const n = 48000 * 30, b = new ArrayBuffer(44 + n * 4), v = new DataView(b), s = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    s(0, "RIFF"); v.setUint32(4, 36 + n * 4, true); s(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, 48000, true); v.setUint32(28, 192000, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); s(36, "data"); v.setUint32(40, n * 4, true);
    if (rich) for (let i = 0; i < n; i++) for (const [c, tones] of [[0, [[45, 5200], [130, 7000], [700, 3600], [3300, 900], [9000, 260]]], [1, [[45, 4200], [180, 5200], [1100, 4600], [4100, 1300], [10500, 380]]]] as const) {
      const t = i / 48000, beat = 0.35 + 0.65 * Math.exp(-3 * ((t * 2 + c * 0.1) % 1));
      v.setInt16(44 + i * 4 + c * 2, beat * tones.reduce((a, [f, l]) => a + l * Math.sin(2 * Math.PI * f * t), 0), true);
    }
    else for (let i = 0; i < n; i++) { v.setInt16(44 + i * 4, 9000 * Math.sin((2 * Math.PI * 120 * i) / 48000), true); v.setInt16(46 + i * 4, 2000 * Math.sin((2 * Math.PI * 9000 * i) / 48000), true); }
    const wav = await put("song.wav", b);
    const db: IDBDatabase = await new Promise((res, rej) => { const r = indexedDB.open("dreepy"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const tx = db.transaction(["folders", "tracks"], "readwrite");
    tx.objectStore("folders").put({ id: 1, path: "Demo", handle: root });
    const rec = (id: number, title: string, spatial: boolean) => ({
      id, folderId: 1, path: spatial ? "song.ec3" : "song.wav", size: 1, mtime: 0, title, artist: "Demo", albumArtist: "Demo", album: "Demo", trackNo: id, discNo: 1, year: 0, genre: "",
      durationSec: 0, spatial, ...(spatial ? { spatialRender: "binaural-dreepy" } : {}), trackGainDb: -3, albumGainDb: null, trackPeak: null, hasArt: false, art: null, format: spatial ? "ec3" : "wav", addedAt: id, loudnessLufs: -18, measured: true, handle: spatial ? ec3 : wav,
    });
    tx.objectStore("tracks").put(rec(1, "First song", true));
    tx.objectStore("tracks").put(rec(2, "Stereo song", false));
    tx.objectStore("tracks").put(rec(3, "Third song", true));
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    db.close();
  }, !!shots);
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.getByText("Tracks", { exact: true }).first().click();
  const row = page.locator(".row", { hasText: "First song" }).first();
  await row.waitFor({ timeout: 15000 });
  await page.waitForFunction(async () => !!(await (await caches.open("openjoc-hrtf")).match("/dreepy-default.sofa")), null, { timeout: 30000, polling: 100 });
  return { ctx, page, errors, asked, row };
}
const playing = (page: any, path: string, from = 0.3) => page.waitForFunction(([p, t]: any) => { const e = (window as any).__el; return e && e.currentTime > t && !e.paused && e.src.includes(p); }, [path, from], { timeout: 30000, polling: 30 });
const badge = (page: any) => page.locator("footer button.spatial");
const cube = (page: any) => page.locator("footer button[aria-label=Visualiser]");
const v = (page: any, x: string) => page.evaluate((x: string) => (window as any)[x], x);

try {
  if (shots) {
    mkdirSync(shots, { recursive: true });
    for (const [name, which, w, h] of [["money-1280", "money", 1280, 800], ["pit-1280", "pit", 1280, 800], ["pit-900", "pit", 900, 700], ["money-480", "money", 480, 800]] as const) {
      song = which;
      const { ctx, page, row } = await open(Math.max(w, 900), h);
      await row.dblclick();
      await playing(page, "/spatial/1");
      await badge(page).click();
      if (w < 900) { // room for the view: the queue closed, the sidebar small
        await page.locator("footer button[aria-label=Queue]").click();
        await page.locator("nav .foot button").click();
        await page.setViewportSize({ width: w, height: h });
      }
      await page.waitForFunction(() => (window as any).__draws > 20, null, { timeout: 15000 });
      await sleep(2500);
      await page.screenshot({ path: join(shots, `${name}.png`) });
      if (name === "pit-1280") { // turned, with the pointer on a bar
        const b = (await page.locator(".room .stage").boundingBox())!, drag = async (dx: number, dy: number) => { await page.mouse.move(b.x + 400, b.y + 420); await page.mouse.down(); await page.mouse.move(b.x + 400 + dx, b.y + 420 + dy, { steps: 12 }); await page.mouse.up(); await sleep(700); };
        await drag(-110, -40);
        await page.mouse.move(b.x + 330, b.y + 330);
        await page.screenshot({ path: join(shots, `${name}-turned.png`) });
        await page.locator(".room").getByRole("button", { name: "Back to the usual angle" }).click();
        await sleep(600);
      }
      await page.locator(".room").getByText("Living room", { exact: true }).click();
      await sleep(1800);
      await page.screenshot({ path: join(shots, `${name}-living.png`) });
      if (name === "money-1280" || name === "money-480") {
        await page.locator("button.pb[aria-label='Next Track']").click();
        await playing(page, "blob:");
        await page.mouse.move(5, 5);
        await sleep(1800);
        await page.screenshot({ path: join(shots, `${name}-stereo-living.png`) });
        await page.locator(".room").getByText("Studio", { exact: true }).click();
        await sleep(1500);
        await page.screenshot({ path: join(shots, `${name}-stereo.png`) });
      }
      if (name === "pit-1280") {
        const part = (n: string) => page.locator(".room .parts").getByRole("button", { name: n }).click();
        await part("Walls"); await page.waitForTimeout(300); await page.screenshot({ path: join(shots, `${name}-open.png`) });
        await part("Speakers"); await page.waitForTimeout(300); await page.screenshot({ path: join(shots, `${name}-bare.png`) });
        await part("Walls"); await part("Speakers");
      }
      if (name === "pit-1280") {
        await page.locator(".room").getByRole("button", { name: "Isolate" }).click();
        await page.locator("aside[aria-label=Isolation]").getByRole("button", { name: "Front left", exact: true }).click();
        await page.mouse.move(600, 600);
        await sleep(1500);
        await page.locator("aside[aria-label=Isolation]").screenshot({ path: join(shots, "isolation.png") });
        await page.locator(".room .nav-btn[aria-label='Full screen']").click();
        await sleep(1200);
        await page.screenshot({ path: join(shots, "pit-full.png") });
      }
      await ctx.close();
      console.log("wrote", name);
    }
  } else {
    const { ctx, page, errors, asked, row } = await open(1280, 800);
    const draws = () => v(page, "__draws"), stage = page.locator(".room .stage");
    /** The eye as the page has it at its usual angle. */
    const looking = async (living = false, stereo = false) => {
      const box = (await stage.boundingBox())!, eye = new Eye();
      eye.furnished = eye.raised = living;
      eye.now.pair = eye.to.pair = stereo ? 1 : 0;
      eye.resize(box.width, box.height);
      return { box, eye };
    };
    /** How much colour a speaker's bars show, 0..255: near 0 for grey. */
    const colour = async (c: number, stereo = false) => {
      const { box, eye } = await looking(false, stereo), n = barsOf(c);
      const corners = [0, n - 1].flatMap((b) => [eye.pixel(...eye.bar(c, b)), eye.pixel(...eye.bar(c, b, 1))]), xs = corners.map((p) => p[0]), ys = corners.map((p) => p[1]), half = METER.bar * eye.size[c]! / 2 / eye.k;
      const l = Math.min(...xs) - half, r = Math.max(...xs) + half, top = Math.min(...ys), foot = Math.max(...ys);
      const png = await page.screenshot({ clip: { x: box.x + l, y: box.y + top, width: r - l, height: foot - top } });
      return page.evaluate(async (d: string) => {
        const img = await createImageBitmap(await (await fetch(d)).blob()), g = new OffscreenCanvas(img.width, img.height).getContext("2d")!;
        g.drawImage(img, 0, 0);
        const p = g.getImageData(0, 0, img.width, img.height).data;
        let most = 0;
        for (let i = 0; i < p.length; i += 4) most = Math.max(most, Math.max(p[i]!, p[i + 1]!, p[i + 2]!) - Math.min(p[i]!, p[i + 1]!, p[i + 2]!));
        return most;
      }, "data:image/png;base64," + png.toString("base64"));
    };
    const FL = 0, FR = 1, LFE = 3, LB = 4;
    const drawn = (more: number, ms = 15000) => page.evaluate(() => (window as any).__draws ?? 0).then((n: number) => page.waitForFunction((n: number) => (window as any).__draws > n, n + more, { timeout: ms }));

    await row.dblclick();
    await playing(page, "/spatial/1");
    check(!asked.includes(three) && (await v(page, "__workers")) === 0, "closed: three.js is not fetched and no levels worker runs", three);
    // the view, while the song plays
    const t0 = Date.now();
    await badge(page).click();
    await page.waitForFunction(() => (window as any).__data > 0 && (window as any).__draws > 5, null, { timeout: 15000 });
    check(asked.includes(three), "the badge opens the view, which loads three.js then", `${Date.now() - t0} ms to the first picture`);
    await page.waitForFunction(() => { const e = (window as any).__el; return e.buffered.length && e.buffered.end(e.buffered.length - 1) - e.currentTime > 5; }, null, { timeout: 20000 });
    const stalls = await v(page, "__stalls"), from = await page.evaluate(() => (window as any).__el.currentTime), n0 = await draws();
    await sleep(6000);
    const played = (await page.evaluate(() => (window as any).__el.currentTime)) - from;
    check((await v(page, "__stalls")) === stalls && played > 5.7, "playback goes on without a stall", `${played.toFixed(2)} s in 6 s, ${(((await draws()) - n0) / 6).toFixed(0)} pictures a second`);
    const lfe = await colour(LFE), fl = await colour(FL);
    check(lfe > 60 && fl < 30, "the fixture lights its one loud speaker (LFE) and no other", `LFE ${lfe}, FL ${fl}`);
    check(!(await stage.evaluate((e: Element) => e.classList.contains("waiting"))), "the levels keep up");
    // seek far ahead
    const s0 = Date.now();
    await page.evaluate(() => { (window as any).__el.currentTime = 70; });
    await playing(page, "/spatial/1", 70.2);
    await page.waitForFunction(() => !document.querySelector(".room .stage.waiting"), null, { timeout: 10000 });
    await drawn(3);
    check((await colour(LFE)) > 60, "a seek: the picture follows", `${Date.now() - s0} ms`);
    // isolate: the stream is asked for with it, goes on from the same place, and all of it comes back
    const isolate = page.getByRole("button", { name: "Isolate", exact: true }), src = () => page.evaluate(() => (window as any).__el.src as string), time = () => page.evaluate(() => (window as any).__el.currentTime as number);
    await isolate.click();
    const chips = page.locator("aside[aria-label=Isolation]"), was = await time();
    check(await chips.getByRole("button", { name: "Subwoofer" }).isDisabled(), "isolate: LFE is not offered on headphones");
    await chips.getByRole("button", { name: "Front left", exact: true }).click();
    await chips.getByRole("button", { name: "Front right", exact: true }).click({ modifiers: ["Shift"] });
    await page.waitForFunction((t: number) => { const e = (window as any).__el; return e.src.endsWith("speakers=3") && e.currentTime > t + 0.3 && !e.paused; }, was, { timeout: 15000 });
    check((await time()) < was + 12, "two speakers alone: the song goes on where it was", `${was.toFixed(1)} -> ${(await time()).toFixed(1)} s`);
    await chips.getByRole("button", { name: /^Object / }).first().click({ modifiers: ["Shift"] });
    await page.waitForFunction(() => { const e = (window as any).__el; return /objects=[1-9]\d*&speakers=3$/.test(e.src) && e.currentTime > 0 && !e.paused && e.readyState > 2; }, null, { timeout: 15000 });
    check((await chips.locator("button.part.on").count()) === 3 && (await page.locator("footer button.alone").innerText()).includes("Left, Right + Object"), "two speakers and an object together");
    await chips.getByRole("button", { name: /^Object / }).first().click();
    await page.waitForFunction(() => /objects=[1-9]\d*&speakers=0$/.test((window as any).__el.src) && !(window as any).__el.paused, null, { timeout: 15000 });
    check((await chips.locator("button.part.on").count()) === 1, "an object takes the speakers' place");
    check((await v(page, "__workers")) === 1, "the view and the tab share one levels worker");
    await page.locator("footer button.alone").click();
    await page.waitForFunction(() => /render=binaural-dreepy$/.test((window as any).__el.src), null, { timeout: 15000 });
    check((await chips.locator("button.part.on").count()) === 0 && (await page.locator("footer button.alone").count()) === 0, "the player bar's label brings the whole song back");
    await chips.getByRole("button", { name: "Only objects", exact: true }).click();
    await page.waitForFunction(() => /objects=[1-9]\d*&speakers=0$/.test((window as any).__el.src) && !(window as any).__el.paused, null, { timeout: 15000 });
    check((await page.locator("footer button.alone").innerText()).includes("Only objects"), "only the sounds placed in the room");
    await chips.getByRole("button", { name: "Only objects", exact: true }).click(); // again: the whole song
    await page.waitForFunction(() => /render=binaural-dreepy$/.test((window as any).__el.src), null, { timeout: 15000 });
    await page.getByRole("tab", { name: "Queue" }).click();
    check((await chips.count()) === 0 && !(await src()).includes("objects"), "the queue is one tab away");
    await playing(page, "/spatial/1", await time());
    // paused: it rests, a seek wakes it, and it rests again
    await page.locator("button.pb[aria-label=Pause]").click();
    await sleep(5000); // (an object that moved fades for a few seconds)
    const p1 = await draws();
    await sleep(1000);
    check((await draws()) === p1, "paused: nothing is drawn once it has settled");
    await page.evaluate(() => { (window as any).__el.currentTime = 40; });
    await drawn(2);
    await sleep(7000); // it draws while the song is read: 20 s ahead and some seconds back
    const p2 = await draws();
    await sleep(1000);
    check((await draws()) === p2 && p2 > p1 && !(await stage.evaluate((e: Element) => e.classList.contains("waiting"))), "a seek while paused draws the new place, then rests");
    await page.locator("button.pb[aria-label=Play]").click();
    // full screen
    await page.locator(".room .nav-btn[aria-label='Full screen']").click();
    await page.waitForFunction(() => !!document.fullscreenElement);
    await page.getByRole("button", { name: "Leave full screen" }).click();
    await page.waitForFunction(() => !document.fullscreenElement);
    check(await page.locator(".room header").isVisible(), "full screen opens and closes");
    // full screen left alone: the buttons and the pointer go, and come back; not while the keyboard is on one
    await page.locator(".room .nav-btn[aria-label='Full screen']").click();
    await page.waitForFunction(() => !!document.fullscreenElement);
    const shown = () => page.evaluate(() => ({ idle: document.querySelector(".room")!.classList.contains("idle"), buttons: Number(getComputedStyle(document.querySelector(".room .leave")!).opacity) > 0, pointer: getComputedStyle(document.querySelector(".room canvas")!).cursor !== "none" }));
    await sleep(3800);
    const alone = await shown();
    await page.mouse.move(300, 300);
    await page.mouse.move(340, 330);
    await sleep(600);
    const stirred = await shown();
    check(alone.idle && !alone.buttons && !alone.pointer && !stirred.idle && stirred.buttons && stirred.pointer, "full screen: buttons and pointer go after three seconds without a move, and come back", JSON.stringify([alone, stirred]));
    await page.getByRole("button", { name: "Leave full screen" }).focus();
    await page.keyboard.press("Shift+Tab");
    await sleep(3800);
    check(!(await shown()).idle, "full screen: they stay while the keyboard is on one of them");
    await page.getByRole("button", { name: "Leave full screen" }).click();
    await page.waitForFunction(() => !document.fullscreenElement);
    // the settings take its place: nothing runs behind them; the render is switched there
    await page.locator("footer").getByRole("button", { name: "Sound settings", exact: true }).click();
    const spatialRow = page.getByRole("button", { name: /^Spatial audio/ });
    if ((await spatialRow.getAttribute("aria-expanded")) !== "true") await spatialRow.click(); // it stays open between visits
    check((await v(page, "__workers")) === 0 && (await page.evaluate(() => (window as any).__gl.every((g: any) => g.isContextLost()))), "the settings page: the worker is stopped and the WebGL context freed");
    await page.getByRole("radio", { name: "Stereo", exact: true }).click();
    await sleep(300);
    await badge(page).click();
    await playing(page, "render=stereo");
    await drawn(5);
    await sleep(500);
    check((await colour(LFE)) > 60, "another render: the view goes on");
    // another spatial song, then a stereo one
    await page.locator("button.pb[aria-label='Next Track']").click();
    await playing(page, "blob:");
    await sleep(2500);
    const l = await colour(FL, true), r = await colour(FR, true);
    check(l > 60 && r > 60 && (await badge(page).count()) === 0 && (await cube(page).isVisible()) && (await page.locator(".room header h1").innerText()) === "Stereo", "a stereo song: its two speakers stand closer, and the view stays reachable", `left ${l}, right ${r}`);
    await page.locator("button.pb[aria-label='Next Track']").click();
    await playing(page, "/spatial/3");
    await sleep(2000);
    check((await colour(LFE)) > 60 && (await colour(FL)) < 30, "the next spatial song: its own levels");
    // the other look: the same levels and places in a furnished room
    const look = (name: string) => page.locator(".room .looks").getByText(name, { exact: true }).click();
    await look("Living room");
    await page.locator(".room.living").waitFor();
    await drawn(10);
    check((await v(page, "__workers")) === 1 && (await page.evaluate(() => (window as any).__gl.filter((g: any) => !g.isContextLost()).length)) === 1, "the living room: still one worker and one WebGL context");
    // slow pictures lower the sharpness; it must never give the picture up, which after a few seconds left a canvas of 0x0
    await sleep(9000);
    const wide = await page.evaluate(() => (document.querySelector(".room canvas") as HTMLCanvasElement).width);
    check(wide > 0, "the living room: the picture is still there after 9 s", `${wide} px wide`);
    {
      const { box, eye } = await looking(true), b = eye.cover(LFE), x = box.x + box.width / 2 + ((b.left + b.right) / 2 - eye.mx) / eye.k, y = box.y + box.height / 2 - (b.bottom + 0.3 - eye.my) / eye.k;
      await page.mouse.click(x, y);
      await page.locator("footer .alone").waitFor({ timeout: 5000 });
      check(true, "the living room: a click on a speaker isolates it");
      await page.keyboard.press("Escape");
      await page.locator("footer .alone").waitFor({ state: "detached", timeout: 5000 });
      await page.getByRole("tab", { name: "Queue" }).click(); // the click opened the Isolation tab, which reads the levels too
    }
    // from the listener's head
    const see = async (name: string) => { await page.locator(".room .spots").getByRole("button", { name, exact: true }).click(); await sleep(1800); };
    await see("Listener");
    {
      const d = await draws(), { box, eye } = await looking(true);
      eye.go("listener", true);
      const b = eye.cover(2), [x, y] = [box.x + box.width / 2 + ((b.left + b.right) / 2 - eye.mx) / eye.k, box.y + box.height / 2 - (b.bottom + 0.15 * (b.top - b.bottom) - eye.my) / eye.k];
      await page.mouse.click(x, y);
      await page.locator("footer .alone").waitFor({ timeout: 5000 });
      check(/Center/.test(await page.locator("footer .alone").innerText()), "from the listener: a click on the speaker in front isolates it", await page.locator("footer .alone").innerText());
      await page.keyboard.press("Escape");
      await page.locator("footer .alone").waitFor({ state: "detached", timeout: 5000 });
      await page.getByRole("tab", { name: "Queue" }).click();
      await page.locator(".room canvas").focus();
      for (let i = 0; i < 26; i++) await page.keyboard.press("ArrowLeft");
      await drawn(3);
      check((await draws()) > d, "from the listener: the arrow keys look all round");
      await page.locator(".room .looks").getByText("Studio", { exact: true }).click();
      await sleep(600);
      const studio = await page.locator(".room .spots button[aria-pressed=true]").innerText();
      await page.locator(".room .looks").getByText("Living room", { exact: true }).click();
      await sleep(600);
      const living = await page.locator(".room .spots button[aria-pressed=true]").innerText();
      check(studio === "Room" && living === "Listener", "each look remembers where it is seen from", `${studio}, ${living}`);
    }
    await see("Room");
    await page.locator("button.pb[aria-label=Pause]").click();
    await sleep(4500);
    const q = await draws();
    await sleep(700);
    check((await draws()) === q, "the living room: nothing is drawn while paused");
    for (const n of ["Speakers", "Walls"]) {
      const b = page.locator(".room .parts").getByRole("button", { name: n }), d = await draws();
      await b.click();
      await page.waitForTimeout(300);
      check((await b.getAttribute("aria-pressed")) === "false" && (await draws()) > d, `the living room: ${n} off is drawn at once, also while paused`);
      await b.click();
    }
    await page.locator("button.pb[aria-label=Play]").click();
    // Ring: drawn while something changes, at rest otherwise
    await look("Ring");
    await page.locator(".room .ring .name.on").first().waitFor({ timeout: 15000 });
    await page.locator("button.pb[aria-label=Pause]").click();
    await sleep(8000);
    const rests = async () => { await sleep(3000); const a = await draws(); await sleep(1000); return (await draws()) === a; };
    check(await rests(), "Ring: nothing is drawn while paused");
    for (const [what, act] of [
      ["turned", () => page.locator(".room .ring canvas").press("ArrowLeft")],
      ["another view", () => page.locator(".room .spots").getByText("Above", { exact: true }).click()],
      ["resized", () => page.setViewportSize({ width: 1200, height: 760 })],
      ["a part isolated", () => page.locator(".room .ring .name.speaker.on").first().click()],
    ] as const) {
      const d = await draws();
      await act();
      await sleep(600);
      check((await draws()) > d && (await rests()), `Ring, paused: ${what}, it is drawn and rests again`);
    }
    await page.locator("footer button.alone").click();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.locator("button.pb[aria-label=Play]").click();
    await look("Studio");
    await drawn(5);
    // closing
    await badge(page).click();
    await page.locator(".room").waitFor({ state: "detached" });
    await sleep(200);
    const d0 = await draws();
    await sleep(500);
    check((await v(page, "__workers")) === 0 && (await draws()) === d0 && (await page.evaluate(() => (window as any).__gl.every((g: any) => g.isContextLost()))), "the badge closes it: no worker, no drawing, no WebGL context left", `workers ${await v(page, "__workers")}, draws ${(await draws()) - d0}, contexts ${await page.evaluate(() => (window as any).__gl.map((g: any) => g.isContextLost()))}`);
    check(!(await page.evaluate(() => { const e = (window as any).__el; return e.paused; })), "and the song plays on");
    await badge(page).click();
    await drawn(3);
    await page.keyboard.press("Escape");
    await page.locator(".room").waitFor({ state: "detached" });
    check(await page.locator(".row").first().isVisible(), "Escape goes back to the page before");
    check(await page.evaluate(async (u: string) => !!(await caches.match(u)), three), "three.js is kept for next time");
    check(!errors.length, "no errors in the page", errors.join(" | "));
    await ctx.close();
    // objects that pause or never sound (the stand-in's)
    made = true;
    {
      const { ctx, page, row } = await open(1280, 800);
      await row.dblclick();
      await playing(page, "/spatial/1");
      await badge(page).click();
      await page.getByRole("button", { name: "Isolate", exact: true }).click();
      const box = (await page.locator(".room .stage").boundingBox())!, eye = new Eye(), tab = page.locator("aside[aria-label=Isolation]"), chip = (i: number) => tab.getByRole("button", { name: new RegExp(`^Object ${i}\\b`) });
      const over = async (i: number, x: number, y: number, z: number) => {
        const at: [number, number, number] = [0, 0, 0];
        eye.resize(box.width, box.height);
        eye.object(x, y, z, at, 0);
        const [px, py] = eye.pixel(...at);
        await page.mouse.move(5, 5);
        await page.mouse.move(box.x + px, box.y + py);
        return (await page.locator(".room .what", { hasText: `Object ${i}` }).count()) === 1;
      };
      const go = async (t: number) => { await page.evaluate((t: number) => { (window as any).__el.currentTime = t; }, t); await playing(page, "/spatial/1", t + 0.3); await page.waitForFunction(() => !document.querySelector(".room .stage.waiting")); await sleep(700); };
      await chip(14).waitFor();
      await sleep(500);
      check((await over(14, 0.62, 0.62, 0.38)) && !(await over(15, 0.5, 0.35, 0.5)) && (await chip(15).count()) === 0, "an object that never sounds is neither in the room nor in the tab");
      check(/, sub-bass$/.test((await chip(14).getAttribute("aria-label"))!) && (await chip(14).locator("svg").count()) === 1 && (await chip(7).locator("svg").count()) === 0, "the tab shows the logo of its kind, and none for a mix");
      await go(35);
      check(!(await over(14, 0.62, 0.62, 0.38)) && (await chip(14).count()) === 1, "one that pauses leaves the room and stays in the tab");
      await tab.getByRole("button", { name: "Only objects", exact: true }).click();
      await page.waitForFunction((m: number) => (window as any).__el.src.includes(`objects=${m}&`), 0b111 << 13, { timeout: 15000 });
      check((await chip(15).count()) === 0, "only the objects: the one not heard yet is among them, and still not listed");
      await page.locator("footer button.alone").click();
      await go(41);
      check(await over(14, 0.62, 0.62, 0.38), "it is back when it sounds again");
      // Ring from the listener, with every speaker sounding
      await page.locator(".room .looks").getByText("Ring", { exact: true }).click();
      await page.locator(".room .ring .name.on").first().waitFor({ timeout: 15000 });
      await page.locator(".room .spots").getByRole("button", { name: "Listener", exact: true }).click();
      await sleep(2500);
      const b = (await page.locator(".room .stage").boundingBox())!, names = () => page.locator(".room .ring .name.speaker.on").allInnerTexts();
      const round = async (dx: number) => { await page.mouse.move(b.x + b.width / 2, b.y + 40); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2 + dx, b.y + 40, { steps: 8 }); await page.mouse.up(); await sleep(900); };
      const front = (await names()).join(" | ").replaceAll("\n", " ");
      await round(490); await round(490);
      const behind = (await names()).join(" | ").replaceAll("\n", " ");
      check(/Center/.test(front) && /Back (left|right)/.test(behind) && !/Center/.test(behind), "Ring from the listener: dragging turns all round", `front: ${front}; behind: ${behind}`);
      // paused: the names sway with the camera while it plays, and a click waits for one to hold still
      await page.locator("button.pb[aria-label=Pause]").click();
      await sleep(3000);
      await page.locator(".room .ring .name.speaker.on", { hasText: "Back" }).first().click();
      await page.locator("footer .alone").waitFor({ timeout: 5000 });
      await page.keyboard.press("Escape");
      await page.locator("footer .alone").waitFor({ state: "detached", timeout: 5000 });
      check(true, "Ring from the listener: a click on a name isolates, Escape gives the whole song back");
      await page.locator(".room .spots").getByRole("button", { name: "Room", exact: true }).click();
      await page.setViewportSize({ width: 900, height: 700 });
      await sleep(2500);
      const under = await page.evaluate(() => { const top = document.querySelector(".room .spots")!.getBoundingClientRect().top; return [...document.querySelectorAll(".ring .name.on")].filter((e) => e.getBoundingClientRect().bottom > top).map((e) => e.textContent); });
      check(!under.length, "Ring: no name under the view buttons", under.join(", "));
      await ctx.close();
    }
    made = false;
    // turning the head: the song arrives as its virtual speakers and the worklet makes the ears
    {
      const { ctx, page, errors, row } = await open(1280, 800);
      await row.dblclick();
      await playing(page, "/spatial/1");
      await badge(page).click();
      const button = page.locator(".room").getByRole("button", { name: "Turn head" });
      await button.click();
      await playing(page, "turn=1", 0.5);
      await page.waitForFunction(() => !!(window as any).__head);
      const pad = page.locator(".room .pad [role=application]");
      await pad.locator("canvas").waitFor();
      check((await button.getAttribute("aria-pressed")) === "true", "Turn head: the stream carries the speakers and the head is shown");
      await page.evaluate(() => {
        const w = window as any, node = w.__head as AudioWorkletNode, split = node.context.createChannelSplitter(2);
        node.connect(split);
        w.__ears = [0, 1].map((i) => { const a = node.context.createAnalyser(); a.fftSize = 32768; split.connect(a, i); return a; });
      });
      /** Left over right of what the node puts out, dB, over the same 3 s of the song. */
      const balance = async () => {
        await page.evaluate(() => { (window as any).__el.currentTime = 4; });
        await playing(page, "/spatial/1", 4.8);
        return page.evaluate(async () => {
          const ears = (window as any).__ears as AnalyserNode[], x = new Float32Array(32768), sum = [0, 0];
          for (let n = 0; n < 5; n++) { ears.forEach((a, i) => { a.getFloatTimeDomainData(x); for (const v of x) sum[i]! += v * v; }); await new Promise((r) => setTimeout(r, 500)); }
          return sum[0]! > 0 && sum[1]! > 0 ? 10 * Math.log10(sum[0]! / sum[1]!) : NaN;
        });
      };
      const front = await balance();
      const drag = async (dx: number, dy: number) => { const b = (await pad.boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx, y + dy, { steps: 10 }); await page.mouse.up(); await sleep(200); };
      await drag(112, 0);
      const said = await page.locator(".room .pad [role=status]").textContent();
      check(/^(89|90|91)° right$/.test(said ?? ""), "dragging the head turns it", said ?? "");
      const right = await balance();
      await drag(-225, 0);
      const left = await balance();
      // what OpenJOC gives offline for this part of the fixture, at front, 90° right and 90° left
      check([front - -1.9, right - -1.0, left - 1.7].every((d) => Math.abs(d) < 0.4), "what is heard turns with it", `L over R: front ${front.toFixed(1)}, right ${right.toFixed(1)}, left ${left.toFixed(1)} dB`);
      await drag(40, -30);
      await pad.dblclick();
      check((await page.locator(".room .pad [role=status]").textContent()) === "Facing front", "a double click faces front again");
      await pad.press("ArrowLeft");
      check((await page.locator(".room .pad [role=status]").textContent()) === "10° left", "the arrow keys turn it too");
      // the same state the other way round: the head stays and the sound goes round it
      const way = (name: string) => page.locator(".room .pad").getByRole("button", { name, exact: true }).click();
      const status = () => page.locator(".room .pad [role=status]").textContent();
      await way("Sound");
      check((await status()) === "Sound from 10° right", "Sound shows the same pose: head left is sound from the right", (await status()) ?? "");
      await pad.press("ArrowRight");
      check((await status()) === "Sound from 20° right", "the right arrow moves the sound right");
      await pad.dblclick();
      check((await status()) === "Sound from straight ahead", "a double click puts the sound in front");
      await drag(112, 0);
      const ball = await balance();
      check(Math.abs(ball - 1.7) < 0.4, "dragged to the right, it sounds as the head turned left", `${(await status()) ?? ""}: L over R ${ball.toFixed(1)} dB`);
      await way("Head");
      check(/^(89|90|91)° left$/.test((await status()) ?? ""), "back to Head: the same pose", (await status()) ?? "");
      await way("Sound");
      check((await page.evaluate(() => JSON.parse(localStorage.getItem("sev-ui") ?? "{}").headView)) === "sound", "the choice is remembered");
      await way("Head");
      const before = await v(page, "__stalls");
      for (let i = 0; i < 6; i++) await drag(i % 2 ? -100 : 100, i % 2 ? 40 : -40);
      check((await v(page, "__stalls")) === before, "turning it does not stall the song");
      // the other heads while turning: built in ones need their download, so the Dreepy head on 9.1.6
      const at = await page.evaluate(() => (window as any).__el.currentTime);
      check(at > 4, "the song goes on", `${at.toFixed(1)} s`);
      await page.screenshot({ path: join(process.env.HEAD_SHOT ?? join(ROOT, "dist"), "head-turn.png") });
      await button.click();
      await page.waitForFunction(() => { const e = (window as any).__el; return !e.src.includes("turn=1") && !e.paused && e.currentTime > 4; }, null, { timeout: 30000 });
      const off = await balance().catch(() => NaN);
      check((await page.locator(".room .pad").count()) === 0 && Number.isFinite(off), "off again: the usual stream, through the same node", `L over R ${off.toFixed(1)} dB`);
      // paused: switched on again (a new source waits), then played
      const play = page.locator("footer button[aria-label=Pause], footer button[aria-label=Play]").first();
      await play.click();
      await page.waitForFunction(() => (window as any).__el.paused);
      await button.click();
      await page.waitForFunction(() => (window as any).__el.src.includes("turn=1"), null, { timeout: 30000 });
      await play.click();
      await playing(page, "turn=1", 4);
      check((await page.locator(".room .pad").count()) === 1, "switched on while paused, it plays with the head turning");
      check(!errors.length, "no errors while turning", errors.join("; "));
      await ctx.close();
    }
    // three.js can not be fetched
    noThree = true;
    const two = await open(1280, 800);
    await two.row.dblclick();
    await playing(two.page, "/spatial/1");
    await badge(two.page).click();
    await two.page.getByText("Could not load this view.").waitFor({ timeout: 10000 });
    check(true, "without a connection at the first opening it says so");
    await two.ctx.close();
  }
} finally {
  await browser.close();
  server.stop(true);
}
if (!shots) { console.log(failed ? `${failed} check(s) FAILED` : "all checks passed"); process.exit(failed ? 1 : 0); }
