// `bun run build:helper`: compiles every helper/*.cs into dist/DreepyHelper.exe with the C# compiler that ships with Windows.
// The bit-perfect output program (helper/bitperfect) is built with cargo and put inside; without Rust the helper is built without it.
import { existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const csc = join(process.env.WINDIR ?? "C:\\Windows", "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
if (!existsSync(csc)) { console.error("the helper is Windows only and needs " + csc); process.exit(1); }
mkdirSync(join(root, "dist"), { recursive: true });
const out = join(root, "dist", "DreepyHelper.exe");
const sources = readdirSync(join(root, "helper")).filter((f) => f.endsWith(".cs")).map((f) => join(root, "helper", f));
// the C runtime inside the program, so that it needs nothing installed
const crate = join(root, "helper", "bitperfect"), output: string[] = [];
if (Bun.which("cargo")) {
  const c = Bun.spawnSync(["cargo", "build", "--release", "--locked"], { cwd: crate, stdout: "inherit", stderr: "inherit", env: { ...process.env, RUSTFLAGS: "-C target-feature=+crt-static" } });
  if (c.exitCode !== 0) process.exit(1);
  output.push(`/resource:${join(crate, "target", "release", "dreepy-output.exe")},dreepy-output.exe`);
} else if (process.env.CI) { console.error("cargo is needed for the output program"); process.exit(1); }
else console.warn("no cargo: the helper is built without bit-perfect playback");
const r = Bun.spawnSync([csc, "/nologo", "/target:winexe", "/optimize+", `/out:${out}`, `/win32icon:${join(root, "web", "icon.ico")}`, `/win32manifest:${join(root, "helper", "app.manifest")}`,
  "/r:System.Windows.Forms.dll", "/r:System.Drawing.dll", "/r:System.Web.Extensions.dll",
  ...output, ...sources], { stdout: "inherit", stderr: "inherit" });
if (r.exitCode !== 0) process.exit(1);
console.log(`helper built: ${out} (${Math.round(statSync(out).size / 1024)} KB)`);
