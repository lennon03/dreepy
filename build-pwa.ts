// The web version (PWA): a static folder, dist/pwa, for any static host (vercel.json points Vercel at it).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { sveltePlugin } from "./svelte-plugin";
import { BUILTIN_CURVES } from "./shared/curves";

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
    plugins: [sveltePlugin(false)],
    conditions: ["browser", "svelte"],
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
const write = (url: string, bytes: Uint8Array | string) => {
  const p = join(out, url === "/" ? "index.html" : url.slice(1));
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, bytes);
  urls.push(url);
};
for (const [url, f] of files) {
  if (url !== "/") { write(url, f.bytes); continue; }
  // the page links the manifest and gets a theme colour; main.ts registers the service worker
  const html = new TextDecoder().decode(f.bytes).replace("</head>",
    `<link rel="manifest" href="/manifest.webmanifest">\n<meta name="theme-color" content="#010102">\n<link rel="apple-touch-icon" href="/icon-192.png">\n</head>`);
  write("/", html);
}
for (const name of ["manifest.webmanifest", "icon-192.png", "icon-512.png", "icon-maskable-512.png"]) write("/" + name, readFileSync(join(root, "web", "pwa", name)));
// OpenJOC's wasm module, read by the measuring worker and the service worker for E-AC-3 songs (the head model is downloaded when used, not part of the app)
write("/openjoc.wasm", readFileSync(join(root, "vendor", "openjoc", "openjoc.wasm")));
// the service worker's spatial playback (E-AC-3 songs as a WAV), a classic script that sw.js loads with importScripts
const spatial = await Bun.build({ entrypoints: [join(root, "web", "pwa", "spatial-sw-entry.ts")], target: "browser", format: "iife", minify: true });
if (!spatial.success) throw new Error("service worker build failed:\n" + spatial.logs.map((l) => String(l.message ?? l)).join("\n"));
write("/sw-spatial.js", new Uint8Array(await spatial.outputs[0]!.arrayBuffer()));
// the worker that measures Atmos songs off the page's thread (web/core/web/spatial-worker.ts), a module worker
const worker = await Bun.build({ entrypoints: [join(root, "web", "core", "web", "spatial-worker.ts")], target: "browser", format: "esm", minify: true });
if (!worker.success) throw new Error("measuring worker build failed:\n" + worker.logs.map((l) => String(l.message ?? l)).join("\n"));
write("/spatial-worker.js", new Uint8Array(await worker.outputs[0]!.arrayBuffer()));
// the built-in curves, read by the web backend
for (const c of BUILTIN_CURVES) write(`/data/${c.rel}`, readFileSync(join(root, "data", c.rel)));

// the service worker caches every file above; its version changes with their contents
const hash = new Bun.CryptoHasher("sha256");
for (const u of [...urls].sort()) hash.update(u).update(readFileSync(join(out, u === "/" ? "index.html" : u.slice(1))));
const sw = readFileSync(join(root, "web", "pwa", "sw.js"), "utf8")
  .replace("__VERSION__", hash.digest("hex").slice(0, 12))
  .replace("__FILES__", JSON.stringify(urls));
writeFileSync(join(out, "sw.js"), sw);

console.log(`done: ${out} (${urls.length + 1} files)`);
