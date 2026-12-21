// `bun scripts/art-perf.ts [albums]` (default 500): scroll timings of the album grid and the tracks list over a big invented library
// with 1500 to 3000 px covers. Needs `bun run build:pwa`. Prints frame times (requestAnimationFrame deltas), long tasks and memory.
// Each view is scrolled twice: the first pass is cold (nothing cached in the page), the second warm. The browser is muted and its profile temporary (see screenshots.ts).
import { readFileSync } from "node:fs";
import { DEFAULT_SETTINGS } from "../shared/defaults";
import { Page, launch, serve, sleep } from "./screenshots";

const ALBUMS = Number(process.argv[2]) || 500;

/** Runs in the page: puts the library into IndexedDB (version 2: the app upgrades it, as for an existing user). */
async function seed(d: { ls: Record<string, string>; albums: number }) {
  localStorage.clear();
  for (const [k, v] of Object.entries(d.ls)) localStorage.setItem(k, v);
  const db: IDBDatabase = await new Promise((res, rej) => {
    const r = indexedDB.open("dreepy", 2);
    r.onupgradeneeded = () => {
      for (const s of ["folders", "tracks", "playlists"]) r.result.createObjectStore(s, { keyPath: "id", autoIncrement: true });
      r.result.createObjectStore("curves", { keyPath: "id" }); r.result.createObjectStore("art"); r.result.createObjectStore("brir");
    };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const rand = (n: number) => { const x = Math.sin(n * 78.233) * 43758.5453; return x - Math.floor(x); };
  // 40 different big covers (gradient, shapes, noise so the JPEG is a realistic size), shared by the albums
  const distinct = 40, blobs: Blob[] = [];
  for (let i = 0; i < distinct; i++) {
    const n = 1500 + (i % 7) * 250;
    const c = new OffscreenCanvas(n, n), x = c.getContext("2d")!;
    const g = x.createLinearGradient(0, 0, n, n); g.addColorStop(0, `hsl(${i * 37 % 360} 60% 22%)`); g.addColorStop(1, `hsl(${(i * 37 + 60) % 360} 70% 52%)`);
    x.fillStyle = g; x.fillRect(0, 0, n, n);
    for (let k = 0; k < 120; k++) { x.globalAlpha = 0.5; x.fillStyle = `hsl(${(i * 37 + k * 9) % 360} 70% ${30 + rand(k) * 40}%)`; x.beginPath(); x.arc(rand(i * 200 + k) * n, rand(i * 200 + k + 99) * n, 20 + rand(k + i) * n / 6, 0, 7); x.fill(); }
    x.globalAlpha = 1;
    const im = x.getImageData(0, 0, n, n), px = im.data;
    for (let p = 0; p < px.length; p += 4) { const v = (Math.random() - 0.5) * 36; px[p] += v; px[p + 1] += v; px[p + 2] += v; }
    x.putImageData(im, 0, 0);
    blobs.push(await c.convertToBlob({ type: "image/jpeg", quality: 0.85 }));
  }
  const tx = db.transaction(["folders", "tracks", "art"], "readwrite");
  tx.objectStore("folders").put({ id: 1, path: "Demo Music" });
  let id = 0;
  for (let a = 0; a < d.albums; a++) {
    const key = `album:Artist ${a}\u0000Album ${a}`;
    tx.objectStore("art").put(blobs[a % distinct], key);
    for (let i = 0; i < 2; i++) {
      id++;
      tx.objectStore("tracks").put({
        id, folderId: 1, path: `Artist ${a}/Album ${a}/0${i + 1} Song ${id}.flac`, size: 9e6, mtime: 1_700_000_000_000, title: `Song ${id}`, artist: `Artist ${a}`, albumArtist: `Artist ${a}`,
        album: `Album ${a}`, trackNo: i + 1, discNo: 1, year: 2000 + (a % 25), genre: "Demo", durationSec: 200, trackGainDb: -3, albumGainDb: -3, hasArt: true, art: key, format: "flac", addedAt: 1_760_000_000_000 + id * 1000,
        loudnessLufs: -15, trackPeak: 0.9, measured: false,
      });
    }
  }
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  db.close();
}

/** Runs in the page: scrolls the biggest scroll area top to bottom at `speed` px/s and records frames, long tasks and heap. */
async function scrollRun(speed: number) {
  let el: HTMLElement | null = null, best = 0;
  for (const e of document.querySelectorAll<HTMLElement>("*")) {
    const o = getComputedStyle(e).overflowY;
    if ((o === "auto" || o === "scroll") && e.scrollHeight > e.clientHeight + 50 && e.scrollHeight > best) { el = e; best = e.scrollHeight; }
  }
  if (!el) throw new Error("nothing to scroll");
  el.scrollTop = 0;
  await new Promise((r) => setTimeout(r, 500));
  const long: number[] = [];
  const po = new PerformanceObserver((l) => { for (const e of l.getEntries()) long.push(e.duration); });
  po.observe({ entryTypes: ["longtask"] });
  const dts: number[] = [];
  const max = el.scrollHeight - el.clientHeight;
  const t0 = performance.now();
  await new Promise<void>((done) => {
    let last = performance.now();
    const tick = (t: number) => {
      dts.push(t - last);
      el!.scrollTop = Math.min(max, ((t - t0) / 1000) * speed);
      last = t;
      if (el!.scrollTop >= max - 1 || t - t0 > 40000) done(); else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await new Promise((r) => setTimeout(r, 1500));
  po.disconnect();
  dts.shift();
  const s = [...dts].sort((a, b) => a - b), q = (f: number) => +s[Math.min(s.length - 1, Math.floor(f * s.length))]!.toFixed(1);
  const imgs = [...document.querySelectorAll("img")].filter((i) => i.currentSrc.startsWith("blob:"));
  const tiles = [...document.querySelectorAll(".art")].filter((e) => { const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; });
  const withImg = tiles.filter((e) => (e.querySelector("img") as HTMLImageElement | null)?.naturalWidth).length;
  const mem = (performance as any).memory;
  return {
    scrolledPx: Math.round(max), frames: dts.length, p50: q(0.5), p95: q(0.95), p99: q(0.99), max: +s[s.length - 1]!.toFixed(1), over33: dts.filter((x) => x > 33).length, over50: dts.filter((x) => x > 50).length,
    longTasks: long.length, longTotalMs: Math.round(long.reduce((a, b) => a + b, 0)), longMaxMs: Math.round(Math.max(0, ...long)), imgsInDom: imgs.length, visibleTiles: tiles.length, withImage: withImg, maxImgPx: Math.max(0, ...imgs.map((i) => i.naturalWidth)), heapMB: mem ? Math.round(mem.usedJSHeapSize / 1e6) : null,
  };
}

/** Resident memory of the browser's processes (Linux), MB. */
function rssMB(pids: number[]): number {
  let kb = 0;
  for (const p of pids) { try { kb += +/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${p}/status`, "utf8"))![1]!; } catch {} }
  return Math.round(kb / 1024);
}

const server = serve(), base = `http://127.0.0.1:${server.port}`;
const { cdp, stop } = await launch();
try {
  const views: [string, object][] = [["album grid", { kind: "albums" }], ["tracks list", { kind: "tracks" }]];
  for (const [name, view] of views) {
    const p = await Page.open(cdp, base, 1280, 800);
    const ls = {
      "dreepy:tour-done": "1", "dreepy:settings": JSON.stringify(DEFAULT_SETTINGS), "dreepy.mode": "\"music\"",
      "dreepy.nav": JSON.stringify({ view, stack: [], ahead: [], settings: null, eqTab: "preview", mainPage: "gear" }),
    };
    await p.go("/seed");
    const t0 = Date.now();
    await p.eval(`(${seed})(${JSON.stringify({ ls, albums: ALBUMS })})`);
    console.log(`\n${name}: ${ALBUMS} albums, ${ALBUMS * 2} songs (seeded in ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    await p.go("/player");
    await p.until(`document.querySelectorAll("img").length > 3`, "covers", 60000);
    await sleep(2500);
    const pids: number[] = (await cdp.send("SystemInfo.getProcessInfo")).processInfo.map((x: any) => x.id);
    console.log(`  memory before: ${rssMB(pids)} MB (browser processes)`);
    for (const pass of ["cold", "warm"]) {
      const r = await p.eval<object>(`(${scrollRun})(${3000})`);
      await sleep(500);
      console.log(`  ${pass}: ${JSON.stringify(r)}  rss ${rssMB(pids)} MB`);
    }
    if (p.errors.length) console.log("  errors:", p.errors.slice(0, 5));
    await p.close();
  }
} finally { await stop(); server.stop(); }
