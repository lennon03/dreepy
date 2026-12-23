// `bun run build:pwa && bun scripts/e2e-spatial.ts [--song <file>] [--render stereo|binaural] [--head dreepy|ku100] [--repeat N]`
// End-to-end check of Atmos playback in the web version: the built PWA (dist/pwa) is served by a small server, Chromium (muted,
// own temp profile) opens it, a spatial song is put into the page's storage (an OPFS file plus the library records, no folder pick),
// and the service worker's /spatial/<id>.wav is played, sought, ended and recovered after the worker was stopped (CDP).
// Needs `playwright` (resolved as the NODE_PATH or /opt/node-tools has it) and Chrome (BROWSER=<path>, else /usr/bin/google-chrome).
// Without --song it plays shared/fixtures/openjoc/joc.lifecycle.ec3, repeated (--repeat, default 20) so seeks leave the buffered part.
// Also checks the setting: the render follows it (the default Dreepy head, which the app downloads itself from the served /hrtf/ file; --head ku100 seeds KU100 and
// picks it instead; stereo; KEMAR without its model), songs play at once without waiting for
// a measure, and the measure runs in the background for the render that plays.
// --song <path> (E2E_MEASURE=1 also waits for its background measure; E2E_MEASURE_MS caps the wait): your own file (read only through this path, never copied into the repo). Exits 1 if a check fails.
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const PWA = join(ROOT, "dist", "pwa");
const args = process.argv.slice(2);
const opt = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const songPath = opt("--song"), wantBinaural = opt("--render") !== "stereo", repeat = Number(opt("--repeat") ?? 20);
const headId = opt("--head") === "ku100" ? "ku100" : "dreepy"; // the head model whose render is expected
const HRTF = join(ROOT, "vendor", "openjoc", "sadie-ii-d1-ku100.ojhrtf");
const BIN = `binaural-${headId}`, HEAD_LABEL = headId === "ku100" ? "KU100 head" : "Dreepy head";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const req = createRequire(import.meta.url);
let chromium: any;
for (const p of [undefined, "/opt/node-tools/node_modules"]) { try { chromium = req(p ? req.resolve("playwright", { paths: [p] }) : "playwright").chromium; break; } catch {} }
if (!chromium) throw new Error("playwright is not installed");
if (!existsSync(join(PWA, "sw.js"))) throw new Error("run `bun run build:pwa` first");

// a static server for dist/pwa
const server = Bun.serve({
  port: 0, hostname: "127.0.0.1",
  fetch(r) {
    const p = new URL(r.url).pathname;
    const f = Bun.file(join(PWA, p === "/" || !/\.\w+$/.test(p) ? "index.html" : p.slice(1))); // paths without a dot are the page (vercel.json rewrite)
    return f.size ? new Response(f, { headers: { "cache-control": "no-store" } }) : new Response("not found", { status: 404 });
  },
});
const base = `http://127.0.0.1:${server.port}`;

let failed = 0;
const check = (ok: boolean, what: string, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${what}${extra ? "  " + extra : ""}`); if (!ok) failed++; };
const timings: Record<string, number> = {};

const browser = await chromium.launch({
  executablePath: process.env.BROWSER ?? (existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined),
  args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required", "--no-sandbox"],
});
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e: Error) => console.log("pageerror:", e.message));
  if (process.env.E2E_LOG) page.on("console", (m: any) => console.log("console:", m.text()));
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("ServiceWorker.enable");
  let version: string | null = null;
  cdp.on("ServiceWorker.workerVersionUpdated", (e: any) => { for (const v of e.versions) if (v.runningStatus === "running" || !version) version = v.versionId; });

  // hooks before the app starts: the audio element (muted), and which nodes feed the BRIR convolution (only it uses a channel splitter)
  await page.addInitScript(() => {
    localStorage.setItem("dreepy.heard", "1"); // straight to the player, not the first-run page
    const w = window as any;
    const A = window.Audio;
    w.Audio = function (...a: unknown[]) { const el = new (A as any)(...a); el.muted = true; w.__el = el; w.__errors = []; el.addEventListener("error", () => w.__errors.push(el.error?.message ?? "error")); return el; };
    const edges = new Set<string>(); const ids = new WeakMap<object, number>(); let n = 0;
    const id = (x: object) => { if (!ids.has(x)) ids.set(x, ++n); return ids.get(x); };
    const c = AudioNode.prototype.connect, d = AudioNode.prototype.disconnect;
    (AudioNode.prototype as any).connect = function (dest: any, ...r: any[]) { if (dest instanceof ChannelSplitterNode) edges.add(`${id(this)}>${id(dest)}`); return (c as any).call(this, dest, ...r); };
    (AudioNode.prototype as any).disconnect = function (dest?: any, ...r: any[]) { if (dest instanceof ChannelSplitterNode) edges.delete(`${id(this)}>${id(dest)}`); else if (dest === undefined) for (const k of [...edges]) if (k.startsWith(`${id(this)}>`)) edges.delete(k); return (d as any).call(this, dest, ...r); };
    w.__brirFed = () => edges.size > 0;
  });
  await page.goto(base + "/player");
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20000 });
  check(true, "the service worker controls the page");

  // ---- the song: an OPFS file, a folder and track records (spatial, with a gain, so nothing is measured), a BRIR file, the head model
  const song = songPath ? new Uint8Array(readFileSync(songPath)) : (() => {
    const one = readFileSync(join(ROOT, "shared", "fixtures", "openjoc", "joc.lifecycle.ec3"));
    const out = new Uint8Array(one.length * repeat);
    for (let i = 0; i < repeat; i++) out.set(one, i * one.length);
    return out;
  })();
  const name = songPath ? (songPath.endsWith(".m4a") ? "song.m4a" : "song.ec3") : "song.ec3";
  const haveHrtf = headId === "dreepy" || existsSync(HRTF); // the Dreepy file is in the repo and served by the app: it is not seeded
  const useBinaural = wantBinaural && haveHrtf;
  await page.evaluate(() => { const i = document.createElement("input"); i.type = "file"; i.id = "e2e-in"; i.multiple = true; document.body.append(i); });
  const files = [{ name, buffer: Buffer.from(song), mimeType: "application/octet-stream" }, ...(headId === "ku100" && haveHrtf ? [{ name: "hrtf.bin", buffer: readFileSync(HRTF), mimeType: "application/octet-stream" }] : [])];
  await page.setInputFiles("#e2e-in", files);
  await page.evaluate(async ({ name, binaural, BIN }) => {
    const input = document.getElementById("e2e-in") as HTMLInputElement;
    const [songFile, hrtf] = [...input.files!];
    const root = await navigator.storage.getDirectory();
    const w = await (await root.getFileHandle(name, { create: true })).createWritable();
    await w.write(songFile!); await w.close();
    const handle = await root.getFileHandle(name);
    if (hrtf) await (await caches.open("openjoc-hrtf")).put("./sadie-ii-d1-ku100.ojhrtf", new Response(hrtf));
    const db: IDBDatabase = await new Promise((res, rej) => { const r = indexedDB.open("dreepy"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const tx = db.transaction(["folders", "tracks", "brir"], "readwrite");
    tx.objectStore("folders").put({ id: 1, path: "E2E", handle: root });
    const rec = (id: number, title: string, render: string) => ({
      id, folderId: 1, path: name, size: songFile!.size, mtime: songFile!.lastModified, title, artist: "E2E", albumArtist: "E2E", album: "E2E", trackNo: id, discNo: 1, year: 0, genre: "",
      durationSec: 0, spatial: true, spatialRender: render, trackGainDb: -3, albumGainDb: null, trackPeak: null, hasArt: false, art: null, format: name.split(".").pop(), addedAt: id, loudnessLufs: -18, measured: true, handle,
    });
    tx.objectStore("tracks").put(rec(1, "A binaural song", binaural ? BIN : "stereo"));
    tx.objectStore("tracks").put(rec(2, "B stereo song", "stereo"));
    tx.objectStore("tracks").put({ ...rec(3, "C unmeasured song", "stereo"), trackGainDb: null, loudnessLufs: null, measured: false, spatialRender: undefined });
    // a 2 channel BRIR, an impulse each, switched on
    const n = 64, b = new ArrayBuffer(44 + n * 4), v = new DataView(b), s = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    s(0, "RIFF"); v.setUint32(4, 36 + n * 4, true); s(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, 48000, true); v.setUint32(28, 192000, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); s(36, "data"); v.setUint32(40, n * 4, true);
    v.setInt16(44, 20000, true); v.setInt16(46, 20000, true);
    tx.objectStore("brir").put({ name: "impulse.wav", bytes: b }, "file");
    tx.objectStore("brir").put({ enabled: true, gainDb: 0 }, "opts");
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    db.close();
  }, { name, binaural: useBinaural, BIN });
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  console.log(`song ${songPath ? "(your file)" : `fixture x${repeat}`}, ${(song.length / 1e6).toFixed(1)} MB, head model ${headId}${haveHrtf ? "" : " missing: stereo only"}`);

  // ---- helpers in the page
  const row = (t: string) => page.locator(".row", { hasText: t }).first();
  const state = () => page.evaluate(() => { const e = (window as any).__el; return e ? { t: e.currentTime, d: e.duration, paused: e.paused, ended: e.ended, src: e.getAttribute("src"), err: e.error?.message ?? null, errors: (window as any).__errors, rs: e.readyState } : null; });
  const until = async (f: string, ms = 20000) => {
    const t0 = Date.now();
    try { await page.waitForFunction(f, null, { timeout: ms, polling: 20 }); } catch (e) { console.log("timed out; element:", JSON.stringify(await state()), "page text:", (await page.evaluate(() => document.body.innerText)).slice(0, 300).replace(/\n/g, " | ")); throw e; }
    return Date.now() - t0;
  };
  const advanced = (to: number) => `(() => { const e = window.__el; return e && !e.error && !e.seeking && e.currentTime > ${to} && !e.paused; })()`;

  // all options of the Sound page's Spatial audio row, and back to the music
  const openSpatial = async () => {
    await page.locator("footer").getByRole("button", { name: "Sound settings", exact: true }).click();
    const spatialRow = page.getByRole("button", { name: /^Spatial audio/ });
    if ((await spatialRow.getAttribute("aria-expanded")) !== "true") await spatialRow.click(); // it stays open between visits
    await page.getByRole("button", { name: "All options", exact: true }).click();
  };
  const toMusic = async () => {
    await page.getByRole("button", { name: "Back to Sound", exact: true }).click();
    await page.getByRole("button", { name: "Music", exact: true }).click();
  };
  const toSetting = async (name: string) => {
    await openSpatial();
    await page.getByRole("radio", { name, exact: true }).click();
    await sleep(500);
    await toMusic();
    await sleep(300);
  };
  // ---- play song A (the Tracks list opened)
  await page.getByText("Tracks", { exact: true }).first().click();
  await row("A binaural song").waitFor({ timeout: 15000 }).catch(async (e: Error) => { if (process.env.E2E_SHOT) await page.screenshot({ path: process.env.E2E_SHOT }); throw e; });
  if (headId === "ku100") { await toSetting(HEAD_LABEL); await row("A binaural song").waitFor(); }
  else if (useBinaural) {
    // the default: the app fetches its head model by itself (the served /hrtf/ file, checked, kept in Cache Storage)
    const t = Date.now();
    await page.waitForFunction(async () => !!(await (await caches.open("openjoc-hrtf")).match("/dreepy-default.sofa")), null, { timeout: 30000, polling: 100 });
    timings.headDownload = Date.now() - t;
    check(true, "the default head model downloaded itself and was kept", `${timings.headDownload} ms`);
  }
  const t0 = Date.now();
  await row("A binaural song").dblclick();
  await until(`!!window.__el && window.__el.currentTime > 0.3 && !window.__el.paused`, 30000);
  timings.start = Date.now() - t0;
  let st = (await state())!;
  check(st.src?.split("?")[0] === "/spatial/1.wav", "the element plays /spatial/1.wav", st.src ?? "");
  const head = await page.evaluate(async () => { const r = await fetch("/spatial/1.wav", { method: "HEAD" }); return { status: r.status, len: Number(r.headers.get("content-length")), render: r.headers.get("x-spatial-render"), type: r.headers.get("content-type") }; });
  const expectDur = (head.len - 44) / 8 / 48000;
  check(head.status === 200 && head.type === "audio/wav", "HEAD answers 200 audio/wav", JSON.stringify(head));
  check(Math.abs(st.d - expectDur) < 0.01, "the element's duration matches the WAV", `${st.d.toFixed(3)} s vs ${expectDur.toFixed(3)} s`);
  check(head.render === (useBinaural ? BIN : "stereo"), "the render is as asked", head.render ?? "");
  const r206 = await page.evaluate(async () => { const r = await fetch("/spatial/1.wav", { headers: { range: "bytes=44-1043" } }); const b = await r.arrayBuffer(); return { status: r.status, cr: r.headers.get("content-range"), n: b.byteLength }; });
  check(r206.status === 206 && r206.n === 1000 && !!r206.cr, "a Range request is a 206", JSON.stringify(r206));
  const r416 = await page.evaluate(async (len) => (await fetch("/spatial/1.wav", { headers: { range: `bytes=${len + 10}-` } })).status, head.len);
  check(r416 === 416, "a Range past the end is a 416");
  const before = st.t;
  await sleep(1500);
  st = (await state())!;
  check(st.t > before + 1, "currentTime advances", `${before.toFixed(2)} -> ${st.t.toFixed(2)}`);
  check(await page.evaluate(() => (window as any).__brirFed()) === !useBinaural, useBinaural ? "BRIR is bypassed for the binaural render" : "BRIR stays on for the stereo render");

  // ---- seek
  const dur = st.d, target = Math.min(dur * 0.6, dur - 6);
  const s0 = Date.now();
  await page.evaluate((t) => { (window as any).__el.currentTime = t; }, target);
  await until(advanced(target + 0.2));
  timings.seek = Date.now() - s0;
  check(true, "a seek resumes playing", `${timings.seek} ms to ${target.toFixed(1)} s`);
  const back = Math.max(0.5, dur * 0.2), s1 = Date.now();
  await page.evaluate((t) => { (window as any).__el.currentTime = t; }, back);
  await until(advanced(back + 0.2));
  timings.seekBack = Date.now() - s1;
  check(true, "a seek back resumes", `${timings.seekBack} ms`);

  // ---- the setting. A song with no gain plays at once (no waiting for a measure, which takes a while in a binaural render)
  const gainOf = (id: number) => page.evaluate((id) => new Promise<{ g: number | null; r: string | null }>((res, rej) => {
    const q = indexedDB.open("dreepy");
    q.onsuccess = () => { const g = q.result.transaction("tracks").objectStore("tracks").get(id); g.onsuccess = () => { q.result.close(); res({ g: g.result?.trackGainDb ?? null, r: g.result?.spatialRender ?? null }); }; g.onerror = () => rej(g.error); };
  }), id);
  const render = (id: number) => page.evaluate(async (id) => (await fetch(`/spatial/${id}.wav`, { method: "HEAD" })).headers.get("x-spatial-render"), id);
  check(await page.getByText("Spatial", { exact: true }).first().isVisible(), "spatial songs carry a Spatial badge");
  const c0 = Date.now();
  await row("C unmeasured song").dblclick();
  await until(`!!window.__el && window.__el.currentTime > 0.3 && !window.__el.paused && /spatial\\/3/.test(window.__el.src)`, 30000);
  timings.startUnmeasured = Date.now() - c0;
  check(timings.startUnmeasured < 15000 && (await gainOf(3)).g === null, "a song with no gain starts at once, before it is measured", `${timings.startUnmeasured} ms`);
  check(await render(3) === (useBinaural ? BIN : "stereo"), "its render follows the setting", (await render(3)) ?? "");
  if (!songPath || process.env.E2E_MEASURE) { // (your own song: a binaural measure takes minutes, so only when asked)
    const m0 = Date.now();
    while ((await gainOf(3)).g === null) { if (Date.now() - m0 > Number(process.env.E2E_MEASURE_MS ?? 180000)) break; await sleep(500); }
    timings.measure = Date.now() - m0;
    const m = await gainOf(3);
    check(m.r === (useBinaural ? BIN : "stereo"), "it was measured in the background, in the render that plays", `${m.g} dB, ${m.r}, ${timings.measure} ms`);
  }
  // plays song A afresh (another song first, so the load is certain to happen and the check does not see the old stream)
  const playA = async () => {
    await row("C unmeasured song").dblclick();
    await until(`!!window.__el && window.__el.currentTime > 0.2 && !window.__el.paused && /spatial\\/3/.test(window.__el.src)`, 30000);
    await row("A binaural song").dblclick();
    await until(`!!window.__el && window.__el.currentTime > 0.2 && !window.__el.paused && /spatial\\/1/.test(window.__el.src)`, 30000);
  };
  await toSetting("Stereo");
  await playA();
  check(await render(1) === "stereo", "setting Stereo: the song plays in stereo");
  check(await page.evaluate(() => (window as any).__brirFed()) === true, "setting Stereo: BRIR is on");
  if (useBinaural) {
    await toSetting(HEAD_LABEL);
    await playA();
    { const r = await render(1), fed = await page.evaluate(() => (window as any).__brirFed()); check(r === BIN && fed === false, `setting ${HEAD_LABEL}: binaural again, BRIR bypassed`, `${r}, BRIR fed ${fed}`); }
  }
  // a head model that is not there (KEMAR): the download fails (blocked here), a plain message shows and stereo plays
  // two heads picked one after the other: the second one's download starts while the first is still on its way
  const asked: string[] = [], held: any[] = [];
  await page.route("**/raw.githubusercontent.com/**", (r: any) => { asked.push(r.request().url()); held.push(r); });
  for (const h of headId === "ku100" ? ["KEMAR"] : ["KU100", "KEMAR"]) await toSetting(`${h} head`);
  check(asked.some((u) => u.includes("kemar")), "a head picked during another download is downloaded too", String(asked.length));
  for (const r of held) await r.abort();
  await page.unroute("**/raw.githubusercontent.com/**");
  await toSetting("Stereo");
  await page.route("**/raw.githubusercontent.com/**", (r: any) => r.abort());
  await openSpatial();
  await page.getByRole("radio", { name: "KEMAR head", exact: true }).click();
  await page.getByText("Could not download the head model").waitFor({ timeout: 30000 });
  check(true, "a failed head model download says so");
  await toMusic();
  await playA();
  { const r = await render(1); check(r === "stereo", "without its head model the song plays in stereo", String(r)); }
  await toSetting(HEAD_LABEL);
  if (useBinaural) await playA();

  // ---- the setting changed while the song plays (and while it is paused): it reloads in the new render at about the same position
  {
    await toSetting(useBinaural ? HEAD_LABEL : "Stereo");
    await playA();
    const from = useBinaural ? BIN : "stereo";
    const seekTo = Math.min((await state())!.d * 0.4, (await state())!.d - 8);
    await page.evaluate((t) => { (window as any).__el.currentTime = t; }, seekTo);
    await until(advanced(seekTo + 0.2), 30000);
    await page.evaluate(() => { const e = (window as any).__el; (window as any).__sw = 0; e.addEventListener("loadstart", () => (window as any).__sw++); });
    const pre = (await state())!;
    check(await render(1) === from, "mid-song switch: starts in the render of the setting", from);
    await toSetting("Stereo"); // (the other direction when already stereo is covered below, with the head model)
    if (useBinaural) {
      await until(`window.__sw >= 1 && !window.__el.paused && window.__el.currentTime > ${pre.t} + 0.3 && window.__el.readyState >= 3`, 30000);
      const post = (await state())!, loadsA = await page.evaluate(() => (window as any).__sw);
      check(await render(1) === "stereo", "mid-song switch to Stereo: the stream is now the stereo render");
      check(post.t >= pre.t - 0.5 && post.t < pre.t + 8, "it continues at about the same position and keeps playing", `${pre.t.toFixed(1)} -> ${post.t.toFixed(1)} s, ${loadsA} reload(s)`);
      check(await page.evaluate(() => (window as any).__brirFed()) === true, "mid-song switch to Stereo: BRIR is switched on");
      // paused: the switch keeps it paused
      await page.locator("button.pb[aria-label=Pause]").click();
      await sleep(300);
      await page.evaluate(() => { (window as any).__sw = 0; });
      const pp = (await state())!.t;
      await toSetting(HEAD_LABEL);
      await until(`window.__sw >= 1 && window.__el.readyState >= 1`, 30000);
      await sleep(800);
      const pst = (await state())!;
      check(pst.paused && Math.abs(pst.t - pp) < 1 && (await render(1)) === BIN, "while paused: reloads in the head render at the same position and stays paused", `${pp.toFixed(1)} -> ${pst.t.toFixed(1)} s, paused ${pst.paused}`);
      check(await page.evaluate(() => (window as any).__brirFed()) === false, "while paused: BRIR is bypassed again");
      await page.locator("button.pb[aria-label=Play]").click();
      await until(advanced(pst.t + 0.2), 30000);
      // rapid toggling ends in the last pick
      await toSetting("Stereo"); await toSetting(HEAD_LABEL);
      await sleep(2500);
      check(await render(1) === BIN && await page.evaluate(() => (window as any).__brirFed()) === false, "rapid toggling ends in the last pick");
    } else {
      check(true, "mid-song switch needs a head model (skipped: stereo only run)");
    }
  }

  // ---- recovery after the service worker is stopped mid-stream
  const rt = Math.min((await state())!.d * 0.8, (await state())!.d - 5);
  await page.evaluate((t) => { (window as any).__el.currentTime = t - 20 < 0 ? 0.5 : t - 20; }, rt);
  await sleep(1200);
  await cdp.send("ServiceWorker.stopWorker", { versionId: version });
  await sleep(1500);
  const errs0 = (await state())!.errors.length;
  const r0 = Date.now();
  await page.evaluate((t) => { (window as any).__el.currentTime = t; }, rt);
  await until(advanced(rt + 0.3), 30000);
  timings.recovery = Date.now() - r0;
  st = (await state())!;
  const bannerError = await page.evaluate(() => /Cannot play|service worker/i.test(document.body.innerText));
  check(st.t > rt && !st.err && !bannerError, "playback resumes after the worker was stopped", `${timings.recovery} ms, element errors during it: ${st.errors.length - errs0}, at ${st.t.toFixed(1)} s`);

  // Chromium does not always fail after the stop (it can play on from what it holds), so the reload path is also driven by an error event
  const pos = (await state())!.t, e1 = Date.now();
  await page.evaluate(() => { const e = (window as any).__el; (window as any).__src0 = e.src; e.dispatchEvent(new Event("error")); });
  await until(`window.__el.readyState >= 3 && window.__el.currentTime >= ${pos - 0.5} && !window.__el.paused && window.__el.currentTime > ${pos} + 0.3`, 30000);
  timings.reload = Date.now() - e1;
  st = (await state())!;
  check(!st.err && !!st.src?.includes("/spatial/"), "an error event reloads the song at the saved position and plays on", `${timings.reload} ms, ${pos.toFixed(1)} -> ${st.t.toFixed(1)} s`);

  // ---- ended
  const endAt = Math.max(0, st.d - 3);
  const e0 = Date.now();
  await page.evaluate((t) => { (window as any).__el.currentTime = t; }, endAt);
  await page.waitForFunction(() => { const e = (window as any).__el; return e.ended || e.currentTime >= e.duration - 0.05; }, null, { timeout: 40000, polling: 50 });
  timings.ended = Date.now() - e0;
  check(true, "the song plays to its end (ended)", `${timings.ended} ms from ${endAt.toFixed(1)} s`);

  // ---- no loop: errors again and again give up after two reloads, with the error the player shows today
  await playA();
  let loads = 0;
  await page.evaluate(() => { const e = (window as any).__el; (window as any).__loads = 0; e.addEventListener("loadstart", () => { if (/\/spatial\/1\.wav/.test(e.src)) (window as any).__loads++; }); (window as any).__banner = false; setInterval(() => { if (/Cannot play/.test(document.body.innerText)) (window as any).__banner = true; }, 30); });
  for (let i = 0; i < 3; i++) { await page.evaluate(() => (window as any).__el.dispatchEvent(new Event("error"))); await sleep(900); }
  loads = await page.evaluate(() => (window as any).__loads);
  const banner = await page.evaluate(() => (window as any).__banner);
  check(loads === 2 && banner, "it gives up after two reloads and shows the error", `reloads ${loads}, error shown ${banner}`);
} finally {
  await browser.close();
  server.stop(true);
}
console.log("timings (ms):", JSON.stringify(timings));
console.log(failed ? `${failed} check(s) FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
