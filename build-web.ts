import { join } from "node:path";
import { sveltePlugin } from "./svelte-plugin";

export interface WebFile { path: string; type: string; bytes: Uint8Array }

const root = import.meta.dir;

/** Bundle web/main.ts (Svelte plugin) in memory. Returns files keyed by URL path ("/app.js"). */
export async function buildWeb(opts: { minify: boolean; dev?: boolean }): Promise<Map<string, WebFile>> {
  const result = await Bun.build({
    entrypoints: [join(root, "web", "main.ts")],
    target: "browser",
    format: "esm",
    minify: opts.minify,
    naming: { entry: "app.[ext]", chunk: "chunk-[hash].[ext]", asset: "asset-[hash].[ext]" },
    plugins: [sveltePlugin(opts.dev ?? false)],
    conditions: ["browser", "svelte"],
  });
  if (!result.success) {
    throw new Error("web build failed:\n" + result.logs.map((l) => String(l.message ?? l)).join("\n"));
  }
  const files = new Map<string, WebFile>();
  for (const out of result.outputs) {
    const name = "/" + out.path.replace(/^\.\//, "").replace(/\\/g, "/");
    files.set(name, { path: name, type: out.type, bytes: new Uint8Array(await out.arrayBuffer()) });
  }
  if (!files.has("/app.css")) files.set("/app.css", { path: "/app.css", type: "text/css", bytes: new Uint8Array() });
  files.set("/icon.svg", { path: "/icon.svg", type: "image/svg+xml", bytes: new Uint8Array(await Bun.file(join(root, "web", "icon.svg")).arrayBuffer()) });
  files.set("/", { path: "/", type: "text/html;charset=utf-8", bytes: new Uint8Array(await Bun.file(join(root, "web", "index.html")).arrayBuffer()) });
  return files;
}
