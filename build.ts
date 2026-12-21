import { join } from "node:path";
import { mkdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { buildWeb } from "./build-web";
import { canPackAppImage, makeAppImage } from "./appimage";
import { fixExeIcon } from "./fix-exe-icon";

const root = import.meta.dir;
const dist = join(root, "dist");
const webDir = join(dist, "web");
const genPath = join(root, "server", "embedded.gen.ts");
const stub = readFileSync(join(root, "server", "embedded.stub.txt"), "utf8");

// `bun run build` makes the Windows exe; `bun run build linux macos` (or `all`) the others, from any OS.
const TARGETS = {
  windows: [{ target: "bun-windows-x64", file: "Dreepy.exe" }],
  linux: [
    { target: "bun-linux-x64", file: "Dreepy-linux-x64" },
    { target: "bun-linux-arm64", file: "Dreepy-linux-arm64" },
  ],
  macos: [
    { target: "bun-darwin-arm64", file: "Dreepy-macos-arm64" },
    { target: "bun-darwin-x64", file: "Dreepy-macos-x64" },
  ],
};
type Os = keyof typeof TARGETS;
const args = process.argv.slice(2);
const wanted = args.includes("all") ? Object.keys(TARGETS) : args.length ? args : ["windows"];
const unknown = wanted.filter((os) => !(os in TARGETS));
if (unknown.length) throw new Error(`unknown target ${unknown.join(", ")}; use windows, linux, macos or all`);

// Only the web files are cleared, so building one OS keeps the others, even while the exe is running.
rmSync(webDir, { recursive: true, force: true });
mkdirSync(webDir, { recursive: true });

console.log("bundling web...");
const files = await buildWeb({ minify: true });
const webEntries: Record<string, { type: string; file: string }> = {};
for (const [url, f] of files) {
  const name = url === "/" ? "index.html" : url.slice(1);
  writeFileSync(join(webDir, name), f.bytes);
  webEntries[url] = { type: f.type, file: "../dist/web/" + name };
}

// Built-in curves.
const dataEntries: Record<string, string> = {
  kasier: "../data/kasier.csv",
  "iem-df-tilt-0.4-bass-8": "../data/targets/iem-df-tilt-0.4-bass-8.txt",
  "iem-df": "../data/targets/iem-df.txt",
};
const imports: string[] = [];
const webLines: string[] = [];
const dataLines: string[] = [];
let n = 0;
for (const [url, e] of Object.entries(webEntries)) {
  imports.push(`import w${n} from ${JSON.stringify(e.file)} with { type: "file" };`);
  webLines.push(`  ${JSON.stringify(url)}: { type: ${JSON.stringify(e.type)}, file: w${n} },`);
  n++;
}
for (const [id, p] of Object.entries(dataEntries)) {
  imports.push(`import d${n} from ${JSON.stringify(p)} with { type: "file" };`);
  dataLines.push(`  ${JSON.stringify(id)}: d${n},`);
  n++;
}
// OpenJOC's wasm module (E-AC-3 / Atmos), read by the --measure child.
imports.push(`import openjoc from ${JSON.stringify("../vendor/openjoc/openjoc.wasm")} with { type: "file" };`);
// Which version this is, for the updater.
const git = (...a: string[]) => Bun.spawnSync(["git", ...a], { cwd: root }).stdout.toString().trim();
const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version as string;
const buildInfo = { version, commit: git("rev-parse", "HEAD"), time: Number(git("show", "-s", "--format=%ct", "HEAD")) };
if (!/^[0-9a-f]{40}$/.test(buildInfo.commit) || !Number.isInteger(buildInfo.time)) throw new Error("the build needs a git checkout to know its commit");
try {
writeFileSync(genPath, `${imports.join("\n")}\nexport const embedded: { web: Record<string, { type: string; file: string }>; data: Record<string, string>; openjoc: string } | null = {\n web: {\n${webLines.join("\n")}\n },\n data: {\n${dataLines.join("\n")}\n },\n openjoc,\n};\nexport const build: { version: string; commit: string; time: number } | null = ${JSON.stringify(buildInfo)};\n`);
  for (const { target, file } of wanted.flatMap((os) => TARGETS[os as Os])) {
    console.log(`compiling ${file}...`);
    // Bun can only set the exe icon when the build runs on Windows.
    const icon = process.platform === "win32" ? [`--windows-icon=${join(root, "web", "icon.ico")}`] : [];
    const flags = target.includes("windows") ? ["--windows-hide-console", ...icon] : [];
    const proc = Bun.spawnSync(
      ["bun", "build", "--compile", `--target=${target}`, ...flags, join(root, "server", "main.ts"), "--outfile", join(dist, file)],
      { cwd: root, stdout: "inherit", stderr: "inherit" },
    );
    if (proc.exitCode !== 0) throw new Error(`compile failed for ${target} (exit ${proc.exitCode})`);
    if (target.includes("windows") && icon.length) fixExeIcon(join(dist, file));
  }
  // Linux builds are shipped as AppImages (made on Linux; CI does it). Elsewhere the raw binaries stay.
  if (wanted.includes("linux")) {
    const arches = { "Dreepy-linux-x64": "x86_64", "Dreepy-linux-arm64": "aarch64" } as const;
    if (canPackAppImage()) {
      for (const [raw, arch] of Object.entries(arches)) {
        console.log(`packing Dreepy-${arch}.AppImage...`);
        await makeAppImage(root, join(dist, raw), arch, join(dist, `Dreepy-${arch}.AppImage`));
        rmSync(join(dist, raw), { force: true });
      }
    } else console.log("the Linux AppImages must be made on Linux with squashfs-tools (mksquashfs); CI does it. The raw binaries are kept.");
  }
} finally {
  writeFileSync(genPath, stub);
}
console.log("done: " + dist);
