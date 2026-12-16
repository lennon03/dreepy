// Builds the extension into extension/dist (load that folder unpacked): `bun run build:extension`.
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const dir = import.meta.dir, out = join(dir, "dist");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// Pages and the service worker are ES modules; the worklet is one self-contained script (shared/loudness is bundled in).
for (const [entry, format] of [["background.ts", "esm"], ["offscreen.ts", "esm"], ["popup.ts", "esm"], ["worklet.ts", "iife"], ["live-worklet.ts", "iife"]] as const) {
  const r = await Bun.build({ entrypoints: [join(dir, entry)], outdir: out, target: "browser", format, minify: false });
  if (!r.success) { for (const l of r.logs) console.error(l); process.exit(1); }
}
for (const f of ["manifest.json", "offscreen.html", "popup.html", "popup.css"]) cpSync(join(dir, f), join(out, f));
console.log(`extension built: ${out}`);
