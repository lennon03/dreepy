// The web version (PWA): a static folder, dist/pwa, for any static host (vercel.json points Vercel at it).
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { sveltePlugin } from "./svelte-plugin";
import { BUILTIN_CURVES } from "./shared/curves";
import { renderMarkdown } from "./shared/markdown";
import { zip } from "./shared/zip";
import { docImage, docLink, DOCS_INDEX } from "./web/router";

const root = import.meta.dir;
const out = join(root, "dist", "pwa");

/** Bundles web/main.ts (Svelte plugin) in memory. Returns the files keyed by URL path ("/app.js"). */
async function buildWeb(): Promise<Map<string, { type: string; bytes: Uint8Array }>> {
  const result = await Bun.build({
    entrypoints: [join(root, "web", "main.ts")],
    target: "browser",
    format: "esm",
    minify: true,
    naming: { entry: "app.[ext]", chunk: "chunk-[hash].[ext]", asset: "asset-[hash].[ext]" },
    splitting: true, // the player, the hub and the guide are separate chunks, loaded when their page opens
    plugins: [sveltePlugin(false)],
    conditions: ["browser", "svelte"],
    define: { DREEPY_BUILT: "true" },
  });
  if (!result.success) throw new Error("web build failed:\n" + result.logs.map((l) => String(l.message ?? l)).join("\n"));
  const files = new Map<string, { type: string; bytes: Uint8Array }>();
  for (const o of result.outputs) files.set("/" + o.path.replace(/^\.\//, "").replace(/\\/g, "/"), { type: o.type, bytes: new Uint8Array(await o.arrayBuffer()) });
  if (!files.has("/app.css")) files.set("/app.css", { type: "text/css", bytes: new Uint8Array() });
  files.set("/icon.svg", { type: "image/svg+xml", bytes: new Uint8Array(await Bun.file(join(root, "web", "icon.svg")).arrayBuffer()) });
  files.set("/", { type: "text/html;charset=utf-8", bytes: new Uint8Array(await Bun.file(join(root, "web", "index.html")).arrayBuffer()) });
  return files;
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

console.log("bundling web (PWA)...");
const files = await buildWeb();
const urls: string[] = [];
let lateChunks = 0;
/** Writes a file; `keep` false leaves it out of the service worker's precache (fetched when used). */
const write = (url: string, bytes: Uint8Array | string, keep = true) => {
  const p = join(out, url === "/" ? "index.html" : url.slice(1));
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, bytes);
  if (keep) urls.push(url);
};
for (const [url, f] of files) {
  // three.js is only for the Spatial audio view: not fetched before it opens, then kept (sw.js)
  const late = url.endsWith(".js") && new TextDecoder().decode(f.bytes).includes("THREE.WebGLRenderer");
  if (url !== "/") { write(url, f.bytes, !late); if (late) lateChunks++; continue; }
  // the page links the manifest and gets a theme colour; main.ts registers the service worker
  const html = new TextDecoder().decode(f.bytes).replace("</head>",
    `<link rel="manifest" href="/manifest.webmanifest">\n<meta name="theme-color" content="#010102">\n<link rel="apple-touch-icon" href="/icon-192.png">\n</head>`);
  write("/", html);
}
if (lateChunks !== 1) throw new Error(`three.js should be in one chunk of its own, it is in ${lateChunks}`);
for (const name of ["manifest.webmanifest", "icon-192.png", "icon-512.png", "icon-maskable-512.png"]) write("/" + name, readFileSync(join(root, "web", "pwa", name)));
// OpenJOC's wasm module, read by the measuring worker and the service worker for E-AC-3 songs (the head model is downloaded when used, not part of the app)
write("/openjoc.wasm", readFileSync(join(root, "vendor", "openjoc", "openjoc.wasm")));
// Dreepy's own head model (a SOFA file), fetched when Atmos songs first play and kept in Cache Storage, so it is not precached
write("/hrtf/dreepy-default.sofa", readFileSync(join(root, "web", "assets", "hrtf", "dreepy-default.sofa")), false);
// the service worker's spatial playback (E-AC-3 songs as a WAV), a classic script that sw.js loads with importScripts
const spatial = await Bun.build({ entrypoints: [join(root, "web", "pwa", "spatial-sw-entry.ts")], target: "browser", format: "iife", minify: true });
if (!spatial.success) throw new Error("service worker build failed:\n" + spatial.logs.map((l) => String(l.message ?? l)).join("\n"));
write("/sw-spatial.js", new Uint8Array(await spatial.outputs[0]!.arrayBuffer()));
// the worker that measures Atmos songs off the page's thread (web/core/web/spatial-worker.ts), a module worker
const worker = await Bun.build({ entrypoints: [join(root, "web", "core", "web", "spatial-worker.ts")], target: "browser", format: "esm", minify: true });
if (!worker.success) throw new Error("measuring worker build failed:\n" + worker.logs.map((l) => String(l.message ?? l)).join("\n"));
write("/spatial-worker.js", new Uint8Array(await worker.outputs[0]!.arrayBuffer()));
// the worker that works out the loudness of the songs the browser decodes (web/core/web/measure-worker.ts), a module worker
const meter = await Bun.build({ entrypoints: [join(root, "web", "core", "web", "measure-worker.ts")], target: "browser", format: "esm", minify: true });
if (!meter.success) throw new Error("loudness worker build failed:\n" + meter.logs.map((l) => String(l.message ?? l)).join("\n"));
write("/measure-worker.js", new Uint8Array(await meter.outputs[0]!.arrayBuffer()));
// the audio worklet that turns the listener's head (web/pwa/head-worklet.ts)
const head = await Bun.build({ entrypoints: [join(root, "web", "pwa", "head-worklet.ts")], target: "browser", format: "esm", minify: true });
if (!head.success) throw new Error("head worklet build failed:\n" + head.logs.map((l) => String(l.message ?? l)).join("\n"));
write("/head-worklet.js", new Uint8Array(await head.outputs[0]!.arrayBuffer()));
// the worker that decodes the speakers' levels for the Spatial audio view (web/core/web/spatial-levels.ts), a module worker
const levels = await Bun.build({ entrypoints: [join(root, "web", "core", "web", "spatial-levels.ts")], target: "browser", format: "esm", minify: true });
if (!levels.success) throw new Error("levels worker build failed:\n" + levels.logs.map((l) => String(l.message ?? l)).join("\n"));
write("/spatial-levels.js", new Uint8Array(await levels.outputs[0]!.arrayBuffer()));
// Direct to DAC (web/core/direct.svelte.ts): the worklet that hands out the finished sound and the worker that sends it
for (const name of ["direct-worklet", "direct-worker"]) {
  const built = await Bun.build({ entrypoints: [join(root, "web", "pwa", `${name}.ts`)], target: "browser", format: "esm", minify: true });
  if (!built.success) throw new Error(`${name} build failed:\n` + built.logs.map((l) => String(l.message ?? l)).join("\n"));
  write(`/${name}.js`, new Uint8Array(await built.outputs[0]!.arrayBuffer()));
}
// the guide (docs/guide/*.md, the source of truth) as JSON pages loaded on demand by /docs: { title, html }, and the list of pages;
// README.md is the index. Its screenshots are copied to /docs-img/ and fetched when a page shows them (not precached).
{
  const dir = join(root, "docs", "guide");
  const pages: { slug: string; title: string }[] = [];
  const images = new Set<string>();
  const order = [...readFileSync(join(dir, "README.md"), "utf8").matchAll(/\]\(([\w-]+)\.md\)/g)].map((m) => m[1]!); // the index lists the pages in reading order
  const rank = (f: string) => { const i = order.indexOf(f.slice(0, -3)); return i < 0 ? order.length : i; };
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".md")).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))) {
    const md = readFileSync(join(dir, f), "utf8");
    const slug = f === "README.md" ? DOCS_INDEX : f.slice(0, -3);
    const title = md.match(/^#\s+(.+)$/m)?.[1] ?? slug;
    const html = renderMarkdown(md, { link: docLink, image: (s) => { const u = docImage(s); images.add(u.slice("/docs-img/".length)); return u; } });
    write(`/docs-data/${slug}.json`, JSON.stringify({ title, html }));
    if (slug !== DOCS_INDEX) pages.push({ slug, title });
  }
  write("/docs-data/pages.json", JSON.stringify(pages));
  for (const img of images) write(`/docs-img/${img}`, readFileSync(join(root, "docs", "screenshots", img)), false);
}
// the built-in curves, read by the web backend
for (const c of BUILTIN_CURVES) write(`/data/${c.rel}`, readFileSync(join(root, "data", c.rel)));

// the extension, for the app to download: always the version that fits this page (a folder inside a zip, with the manifest's key: see extension/zip.ts)
{
  const r = Bun.spawnSync(["bun", join(root, "extension", "build.ts")], { stdout: "ignore", stderr: "inherit" });
  if (r.exitCode !== 0) throw new Error("extension build failed");
  const dir = join(root, "extension", "dist");
  const entries = (readdirSync(dir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
  write("/dreepy-extension.zip", zip(entries.map((f) => ({ name: "dreepy-extension/" + f.slice(dir.length + 1).replace(/\\/g, "/"), bytes: readFileSync(f) }))), false);
}

// the service worker caches every file above; its version changes with their contents
const hash = new Bun.CryptoHasher("sha256");
for (const u of [...urls].sort()) hash.update(u).update(readFileSync(join(out, u === "/" ? "index.html" : u.slice(1))));
const sw = readFileSync(join(root, "web", "pwa", "sw.js"), "utf8")
  .replace("__VERSION__", hash.digest("hex").slice(0, 12))
  .replace("__FILES__", JSON.stringify(urls));
writeFileSync(join(out, "sw.js"), sw);

console.log(`done: ${out} (${urls.length + 1} files)`);
