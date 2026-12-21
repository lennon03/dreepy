// Builds the extension and zips it: `bun run zip:extension` -> dist/dreepy-extension-<version>.zip, the one people unpack and load.
// The manifest's `key` stays in it: it pins the id, and the web version only finds the extension under that id (EXTENSION_ID).
// `--store` removes it, for an upload to the Chrome Web Store, which assigns its own id. Needs `zip` (or Windows' tar).
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

await import("./build");
const root = join(import.meta.dir, ".."), src = join(import.meta.dir, "dist"), stage = join(root, "dist", "extension-zip");
rmSync(stage, { recursive: true, force: true });
mkdirSync(join(root, "dist"), { recursive: true });
cpSync(src, stage, { recursive: true });

const manifestPath = join(stage, "manifest.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
if (process.argv.includes("--store")) delete manifest.key;
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

const zip = join(root, "dist", `dreepy-extension-${manifest.version}.zip`);
rmSync(zip, { force: true });
const cmd = Bun.which("zip") ? ["zip", "-r", "-q", zip, "."] : [process.platform === "win32" ? join(process.env.WINDIR ?? "C:\\Windows", "System32", "tar.exe") : "tar", "-a", "-c", "-f", zip, "."]; // Windows' own tar: another one on the PATH reads "C:" as a host
const r = Bun.spawnSync(cmd, { cwd: stage, stdout: "inherit", stderr: "inherit" });
rmSync(stage, { recursive: true, force: true });
if (r.exitCode !== 0) { console.error("zipping failed (needs `zip` or tar)"); process.exit(1); }
console.log(`extension zipped: ${zip}`);
