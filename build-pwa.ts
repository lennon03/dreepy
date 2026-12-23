// The web version (PWA): a static folder, dist/pwa, for any static host (vercel.json points Vercel at it).
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildSite } from "./build-web";
import { zip } from "./shared/zip";

const root = import.meta.dir;
const out = join(root, "dist", "pwa");

console.log("bundling web (PWA)...");
const { urls, write, version } = await buildSite({
  entry: "web/main.ts",
  out,
  // the page links the manifest and gets a theme colour; main.ts registers the service worker
  head: `<link rel="manifest" href="/manifest.webmanifest">\n<meta name="theme-color" content="#010102">\n<link rel="apple-touch-icon" href="/icon-192.png">\n`,
  extra: ["manifest.webmanifest", "icon-192.png", "icon-512.png", "icon-maskable-512.png"].map((n) => ["/" + n, "web/pwa/" + n]),
});

// the extension, for the setup to download: always the version that fits this page (a folder inside a zip, with the manifest's key: see extension/zip.ts)
{
  const r = Bun.spawnSync(["bun", join(root, "extension", "build.ts")], { stdout: "ignore", stderr: "inherit" });
  if (r.exitCode !== 0) throw new Error("extension build failed");
  const dir = join(root, "extension", "dist");
  const entries = (readdirSync(dir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
  write("/dreepy-extension.zip", zip(entries.map((f) => ({ name: "dreepy-extension/" + f.slice(dir.length + 1).replace(/\\/g, "/"), bytes: readFileSync(f) }))), false);
}

// the service worker caches every file above; its version changes with their contents
const sw = readFileSync(join(root, "web", "pwa", "sw.js"), "utf8")
  .replace("__VERSION__", version())
  .replace("__FILES__", JSON.stringify(urls));
writeFileSync(join(out, "sw.js"), sw);

console.log(`done: ${out} (${urls.length + 1} files)`);
