// `bun run build:pwa && (cd helper/bitperfect && cargo build --release) && bun scripts/e2e-direct.ts`
// Direct to DAC end to end on Linux, with no sound card: the built page in Chromium, the real helper on its port (4478, which
// must be free) and the real output program with its silent, clocked device (DREEPY_OUTPUT_DUMMY=clock), which writes what a
// DAC would get to a file. The system volume is a stand-in `pactl` (-18 dB). Checks: the volume over a reload and in and out, the browser's own output stays off, the song arrives whole and at the right level, pause,
// seek, a helper that dies, the guard before a bit-perfect song, and turning it off. Exits 1 if a check fails.
// Needs `playwright` and Chrome as scripts/e2e-spatial.ts does. PICTURES=<folder> also saves the control at 1280 and 390.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PLAYER_MIN_DB } from "../shared/defaults";
import { posToDb } from "../shared/taper";

const ROOT = join(import.meta.dir, "..");
const PWA = join(ROOT, "dist", "pwa");
const BIN = join(ROOT, "helper", "bitperfect", "target", "release", "dreepy-output");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PICTURES = process.env.PICTURES;
if (!existsSync(join(PWA, "direct-worker.js"))) throw new Error("run `bun run build:pwa` first");
if (!existsSync(BIN)) throw new Error("run `cargo build --release` in helper/bitperfect first");
if (await fetch("http://127.0.0.1:4478/").then(() => true, () => false)) throw new Error("something is already on port 4478");

const req = createRequire(import.meta.url);
let chromium: any;
for (const p of [undefined, "/opt/node-tools/node_modules"]) { try { chromium = req(p ? req.resolve("playwright", { paths: [p] }) : "playwright").chromium; break; } catch {} }
if (!chromium) throw new Error("playwright is not installed");

const server = Bun.serve({
  port: 0, hostname: "127.0.0.1",
  fetch(r) {
    const p = new URL(r.url).pathname;
    const f = Bun.file(join(PWA, p === "/" || !/\.\w+$/.test(p) ? "index.html" : p.slice(1)));
    return f.size ? new Response(f, { headers: { "cache-control": "no-store" } }) : new Response("not found", { status: 404 });
  },
});
const base = `http://127.0.0.1:${server.port}`;
const dir = mkdtempSync(join(tmpdir(), "dreepy-direct-"));
const capture = join(dir, "capture.f32");
// the system volume the helper reads
mkdirSync(join(dir, "bin"));
writeFileSync(join(dir, "bin", "pactl"), `#!/bin/sh
case "$1" in get-sink-volume) echo "Volume: front-left: 32768 /  50% / -18.00 dB,   front-right: 32768 /  50% / -18.00 dB";; get-sink-mute) echo "Mute: no";; esac
`);
chmodSync(join(dir, "bin", "pactl"), 0o755);
const helper = Bun.spawn(["bun", join(ROOT, "server", "main.ts")], {
  env: { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}`, DREEPY_HELPER_DATA: join(dir, "data"), DREEPY_HELPER_ORIGINS: base, DREEPY_OUTPUT_DUMMY: `clock,ppm=200,bits=32,capture=${capture}` },
  stdout: "ignore", stderr: "inherit",
});

let failed = 0;
const check = (ok: boolean, what: string, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${what}${extra ? "  " + extra : ""}`); if (!ok) failed++; };

const browser = await chromium.launch({
  executablePath: process.env.BROWSER ?? (existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined),
  args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required", "--no-sandbox"],
});
/** Left channel of what the device got from byte `from` on. */
const got = (from = 0) => {
  const bytes = existsSync(capture) ? readFileSync(capture).subarray(from) : Buffer.alloc(0);
  const all = new Float32Array(new Uint8Array(bytes).buffer, 0, Math.floor(bytes.length / 4));
  return all.filter((_, i) => i % 2 === 0);
};
const size = () => (existsSync(capture) ? statSync(capture).size : 0);
const peakOf = (a: Float32Array) => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
const stepOf = (a: Float32Array) => a.reduce((m, x, i) => (i ? Math.max(m, Math.abs(x - a[i - 1]!)) : 0), 0);

try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e: Error) => errors.push(e.message));
  await page.addInitScript(() => {
    localStorage.setItem("dreepy.heard", "1");
    const w = window as any;
    const A = window.Audio;
    w.Audio = function (...a: unknown[]) { const el = new (A as any)(...a); if (!w.__el) w.__el = el; return el; };
    const C = window.AudioContext;
    w.AudioContext = class extends C { constructor(o?: AudioContextOptions) { super(o); w.__ctx = this; } };
    // every node that is wired to the speakers
    const direct = new Set<AudioNode>(), c = AudioNode.prototype.connect, d = AudioNode.prototype.disconnect;
    (AudioNode.prototype as any).connect = function (to: any, ...r: any[]) { if (to instanceof AudioDestinationNode) direct.add(this); return (c as any).call(this, to, ...r); };
    (AudioNode.prototype as any).disconnect = function (to?: any, ...r: any[]) { if (to === undefined || to instanceof AudioDestinationNode) direct.delete(this); return (d as any).call(this, to, ...r); };
    w.__speakers = () => [...direct].map((n) => n.constructor.name);
  });
  await page.goto(base + "/player");

  // two songs in the page's storage: a 440 Hz tone at half scale, and the same to be played bit-perfect
  await page.evaluate(async () => {
    const rate = 48000, n = rate * 40, b = new ArrayBuffer(44 + n * 4), v = new DataView(b);
    const s = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    s(0, "RIFF"); v.setUint32(4, 36 + n * 4, true); s(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); s(36, "data"); v.setUint32(40, n * 4, true);
    for (let i = 0; i < n; i++) { const x = Math.round(16384 * Math.sin((2 * Math.PI * 440 * i) / rate)); v.setInt16(44 + 4 * i, x, true); v.setInt16(46 + 4 * i, x, true); }
    const root = await navigator.storage.getDirectory();
    const w = await (await root.getFileHandle("tone.wav", { create: true })).createWritable();
    await w.write(b); await w.close();
    const handle = await root.getFileHandle("tone.wav"), file = await handle.getFile();
    const db: IDBDatabase = await new Promise((res, rej) => { const r = indexedDB.open("dreepy"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const tx = db.transaction(["folders", "tracks"], "readwrite");
    tx.objectStore("folders").put({ id: 1, path: "E2E", handle: root });
    tx.objectStore("tracks").put({
      id: 1, folderId: 1, path: "tone.wav", size: file.size, mtime: file.lastModified, title: "A tone", artist: "E2E", albumArtist: "E2E", album: "E2E", trackNo: 1, discNo: 1, year: 0, genre: "",
      durationSec: 40, spatial: false, trackGainDb: 0, albumGainDb: null, trackPeak: 0.5, hasArt: false, art: null, format: "wav", addedAt: 1, loudnessLufs: -9, measured: true, handle,
    });
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    db.close();
  });

  await page.goto(base + "/settings/advanced");
  const output = page.getByRole("group", { name: "Output" });
  await output.waitFor();
  check((await output.getByRole("button").allInnerTexts()).join() === "Off,Direct to DAC,Bit-perfect", "one control: Off, Direct to DAC, Bit-perfect");
  const picture = async (name: string) => {
    if (!PICTURES) return;
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await sleep(600);
      await page.locator(".set-sec", { has: output }).screenshot({ path: join(PICTURES, `${name}-${width}.png`) });
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    await sleep(300);
  };
  await picture("off");
  await output.getByRole("button", { name: "Direct to DAC" }).click();
  await page.getByRole("button", { name: "Turn on", exact: true }).waitFor();
  await picture("confirm");
  await page.getByRole("button", { name: "Turn on", exact: true }).click();
  await page.waitForFunction(() => localStorage.getItem("dreepy.output") === "direct" && (window as any).__ctx?.sinkId?.type === "none", null, { timeout: 15000 });
  check(true, "turned on: the browser has no output device of its own");
  await sleep(500);
  check(size() === 0 || peakOf(got()) === 0, "nothing sounds until something is played");

  await picture("on");

  const toSong = async () => {
    await page.goto(base + "/player"); // a fresh page: the choice is kept
    await page.getByText("Tracks", { exact: true }).first().click();
    await page.locator(".row", { hasText: "A tone" }).first().waitFor();
  };
  await toSong();
  await page.locator(".row", { hasText: "A tone" }).first().dblclick();
  await page.waitForFunction(() => (window as any).__el?.currentTime > 2, null, { timeout: 20000 });
  const speakers = await page.evaluate(() => (window as any).__speakers());
  check(speakers.join() === "AudioWorkletNode", "only the tap is wired to the context's end", speakers.join());
  // Dreepy's volume takes the system's -18 dB over
  const expected = 0.5 * 10 ** (-18 / 20);
  const playing = got(Math.max(0, size() - 48000 * 8));
  // (the volume boost follows that quiet volume and adds a little at 440 Hz: within 1 dB)
  const level = peakOf(playing), rate = await page.evaluate(() => (window as any).__ctx.sampleRate as number);
  const own = 2 * Math.sin((Math.PI * 440) / rate); // the steepest step of a 440 Hz tone, for a peak of 1, at the context's rate
  check(Math.abs(20 * Math.log10(level / expected)) < 1, "the tone reaches the device at Dreepy's volume", `peak ${level.toFixed(6)}, the volume alone would give ${expected.toFixed(6)}`);
  const whole = got();
  check(peakOf(whole) < level * 1.01, "nothing was ever louder than that, the start included", `peak ${peakOf(whole).toFixed(6)}`);
  check(stepOf(whole) < level * own * 1.03, "no clicks from the start on", `largest step ${(stepOf(whole) / level).toFixed(4)} of the peak; the tone's own is ${own.toFixed(4)} at ${rate} Hz`);

  const shown = () => page.evaluate(() => (window as any).__el.currentTime as number);
  await page.getByRole("button", { name: "Pause", exact: true }).first().click();
  const a = size();
  await sleep(600);
  const b = size();
  await sleep(600);
  check(size() === b && b - a < 48000 * 8 * 0.2, "pause: the device goes quiet at once", `${((b - a) / 384).toFixed(0)} ms more`);
  const stopped = await shown();
  await page.getByRole("button", { name: "Play", exact: true }).first().click();
  await sleep(1500);
  check((await shown()) > stopped + 1 && size() > b, "play goes on from there", `${stopped.toFixed(2)} -> ${(await shown()).toFixed(2)} s`);
  const seekFrom = size();
  await page.keyboard.press("ArrowRight");
  await sleep(1000);
  const after = got(seekFrom);
  check(after.length > 30000 && stepOf(after) < level * own * 1.03, "a seek: faded, no click", `largest step ${(stepOf(after) / level).toFixed(4)} of the peak`);

  // bit-perfect after that quiet playing: the guard asks first, and nothing louder reaches the device until the answer
  const choose = async (name: string) => {
    await page.goto(base + "/settings/advanced");
    await output.getByRole("button", { name }).click();
    await page.getByRole("button", { name: "Turn on", exact: true }).click();
    await page.waitForTimeout(500);
    await page.goto(base + "/player");
    await page.getByText("Tracks", { exact: true }).first().click();
    await page.locator(".row", { hasText: "A tone" }).first().dblclick();
  };
  const quiet = size();
  await choose("Bit-perfect");
  const warning = page.getByRole("alertdialog").filter({ hasText: "Full volume ahead" });
  await warning.waitFor({ timeout: 20000 }).catch(async (e: Error) => { console.log(await page.evaluate(() => JSON.stringify({ q: localStorage.getItem("dreepy.quieter"), mode: localStorage.getItem("dreepy.output"), text: document.body.innerText.slice(0, 600) })), errors); throw e; });
  await sleep(1000);
  check(peakOf(got(quiet)) < level * 1.01, "bit-perfect after quieter sound: paused with a warning", `peak since ${peakOf(got(quiet)).toFixed(6)}`);
  const asked = size();
  if (PICTURES) await page.screenshot({ path: join(PICTURES, "warning-1280.png") });
  await warning.getByRole("button", { name: "Play", exact: true }).click();
  await sleep(2500);
  check(Math.abs(peakOf(got(asked)) - 0.5) < 0.001, "Play: the file at full level", `peak ${peakOf(got(asked)).toFixed(6)}`);
  // and back: Direct to DAC again, never louder than before
  await choose("Direct to DAC");
  await page.waitForFunction(() => (window as any).__ctx?.sinkId?.type === "none" && !(window as any).__el.paused, null, { timeout: 20000 });
  await sleep(1000);
  const again = size();
  await sleep(1000);
  check(peakOf(got(again)) > level * 0.9 && peakOf(got(again)) < level * 1.01, "back to Direct to DAC: at the quiet volume again", `peak ${peakOf(got(again)).toFixed(6)}`);

  // the volume: as left over a reload, given back on leaving, and in and out changes nothing
  // (read from the player bar's slider: the saved settings' volume is not what a page starts with)
  const slider = page.locator("footer").getByRole("slider", { name: "Player volume" });
  const volume = async () => {
    await sleep(900);
    // to the player without loading the page again (a fresh page in Off starts at full volume)
    if (!page.url().endsWith("/player")) { await page.evaluate(() => { history.pushState(null, "", "/player"); dispatchEvent(new PopStateEvent("popstate")); }); await sleep(600); }
    return Math.round(posToDb(Number(await slider.getAttribute("aria-valuenow")), PLAYER_MIN_DB, 0) * 100) / 100;
  };
  const go = async (path: string) => { await page.evaluate((p) => { history.pushState(null, "", p); dispatchEvent(new PopStateEvent("popstate")); }, path); await sleep(600); };
  const setMode = async (name: string) => {
    await go("/settings/advanced");
    await output.getByRole("button", { name }).click();
    if (name !== "Off") await page.getByRole("button", { name: "Turn on", exact: true }).click();
    await sleep(900);
  };
  const near = (a: number, b: number) => Math.abs(a - b) < 0.02;
  check(near(await volume(), -18), "in Direct to DAC Dreepy's volume holds the system's -18 dB", String(await volume()));
  await slider.focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowDown");
  const turned = await volume();
  check(turned < -19, "turned down by hand", `${turned} dB`);
  for (let i = 0; i < 3; i++) await page.goto(base + "/player");
  const reloaded = await volume(), from = size();
  await page.getByText("Tracks", { exact: true }).first().click();
  await page.locator(".row", { hasText: "A tone" }).first().dblclick();
  await page.waitForFunction(() => (window as any).__ctx?.sinkId?.type === "none" && !(window as any).__el.paused, null, { timeout: 20000 });
  await sleep(1500);
  const heard = peakOf(got(from)), want = 0.5 * 10 ** (turned / 20);
  check(near(reloaded, turned) && near(await volume(), turned) && Math.abs(20 * Math.log10(heard / want)) < 1, "after reloads the volume is as it was left, at the device too", `${reloaded} dB, peak ${heard.toFixed(5)} for ${want.toFixed(5)}`);
  await setMode("Off");
  const given = await volume();
  check(near(given, turned + 18), "leaving gives the system's share back: as loud as it was heard", `${turned} -> ${given} dB`);
  const rounds: number[] = [];
  for (let i = 0; i < 3; i++) {
    await setMode("Direct to DAC");
    rounds.push(await volume());
    if (i === 1) await page.goto(base + "/player"); // a reload inside one round
    await setMode("Off");
    rounds.push(await volume());
  }
  check(rounds.every((v, i) => near(v, i % 2 ? given : turned)), "in and out three times changes nothing", `${given} | ${rounds.join(", ")}`);
  await setMode("Direct to DAC");
  await page.goto(base + "/player");
  await page.getByText("Tracks", { exact: true }).first().click();
  await page.locator(".row", { hasText: "A tone" }).first().dblclick();
  await page.waitForFunction(() => (window as any).__ctx?.sinkId?.type === "none" && !(window as any).__el.paused, null, { timeout: 20000 });

  // the helper dies under it
  helper.kill();
  await helper.exited;
  await page.waitForFunction(() => (window as any).__el.paused, null, { timeout: 8000 });
  await sleep(500);
  const state = await page.evaluate(() => ({ sink: (window as any).__ctx.sinkId?.type, speakers: (window as any).__speakers(), text: document.body.innerText }));
  check(state.sink === "none" && state.speakers.length === 0, "the helper gone: paused, and still nothing for the speakers", JSON.stringify(state.speakers));
  check(/helper stopped|helper is not running/i.test(state.text), "and it says so");
  await page.getByRole("button", { name: "Play", exact: true }).first().click();
  await sleep(1500);
  check(await page.evaluate(() => (window as any).__el.paused && (window as any).__ctx.sinkId?.type === "none"), "play without the helper stays paused and silent");
  const without = await volume();
  await setMode("Off");
  check(await page.evaluate(() => localStorage.getItem("dreepy.output") === "off" && !localStorage.getItem("dreepy.takeover")), "off again, with the helper gone");
  check(near(await volume(), without), "and the volume is not raised, since the system's cannot be read", `${without} dB`);
  check(errors.length === 0, "no errors in the page", errors.join(" | "));
} finally {
  await browser.close().catch(() => {});
  helper.kill();
  server.stop(true);
  rmSync(dir, { recursive: true, force: true });
}
console.log(failed ? `${failed} FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
