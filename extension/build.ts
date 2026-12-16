// Builds the extension into extension/dist (load that folder unpacked): `bun run build:extension`.
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const dir = import.meta.dir, out = join(dir, "dist");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// Pages and the service worker are ES modules; the loudness tap is one self-contained script.
for (const [entry, format] of [["background.ts", "esm"], ["offscreen.ts", "esm"], ["popup.ts", "esm"], ["live-worklet.ts", "iife"]] as const) {
  const r = await Bun.build({ entrypoints: [join(dir, entry)], outdir: out, target: "browser", format, minify: false });
  if (!r.success) { for (const l of r.logs) console.error(l); process.exit(1); }
}
for (const f of ["manifest.json", "offscreen.html", "popup.html", "popup.css"]) cpSync(join(dir, f), join(out, f));
cpSync(join(dir, "icons"), join(out, "icons"), { recursive: true });
// the app's font, for the popup
for (const f of ["Inter-Regular.ttf", "Inter-Medium.otf", "Inter-SemiBold.ttf"]) cpSync(join(dir, "..", "web", "assets", "fonts", f), join(out, "fonts", f));
console.log(`extension built: ${out}`);
