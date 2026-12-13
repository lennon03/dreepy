import { join } from "node:path";
import type { BunPlugin } from "bun";
import { sveltePlugin } from "./svelte-plugin";

export interface WebFile { path: string; type: string; bytes: Uint8Array }

const root = import.meta.dir;

/** Leaves the other version's backend (web/core/backend-*.ts) out of the bundle: an empty module stands in for it. */
function onlyBackend(keep: "web" | "server"): BunPlugin {
  const drop = keep === "web" ? "server" : "web";
  return {
    name: "only-backend",
    setup(build) {
      build.onResolve({ filter: new RegExp(`/backend-${drop}$`) }, () => ({ path: drop, namespace: "dropped-backend" }));
      build.onLoad({ filter: /.*/, namespace: "dropped-backend" }, () => ({ contents: `export const ${drop}Backend = null;`, loader: "js" }));
    },
  };
}

/** Bundle web/main.ts (Svelte plugin) in memory. Returns files keyed by URL path ("/app.js").
 * `web`: the web version (PWA), which sets the one flag read by web/core/platform.ts. */
export async function buildWeb(opts: { minify: boolean; dev?: boolean; web?: boolean }): Promise<Map<string, WebFile>> {
  const result = await Bun.build({
    entrypoints: [join(root, "web", "main.ts")],
    target: "browser",
    format: "esm",
    minify: opts.minify,
    naming: { entry: "app.[ext]", chunk: "chunk-[hash].[ext]", asset: "asset-[hash].[ext]" },
    plugins: [sveltePlugin(opts.dev ?? false), onlyBackend(opts.web ? "web" : "server")],
    conditions: ["browser", "svelte"],
    define: opts.web ? { __DREEPY_WEB__: "true" } : {},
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
