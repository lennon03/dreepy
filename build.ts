// `bun run build linux macos` (or `all`, the default) compiles the helper for Linux and macOS, from any OS, into dist/.
// A Linux helper carries the bit-perfect output program (helper/bitperfect), built here with cargo for this machine's
// processor, or taken from DREEPY_OUTPUT_LINUX_X64 / DREEPY_OUTPUT_LINUX_ARM64 (the release builds each on its own machine).
// The Windows helper is the C# program in helper/ (`bun run build:helper`). No window app: the PWA is built by build-pwa.ts.
import { join } from "node:path";
import { writeFileSync, readFileSync, existsSync } from "node:fs";

const root = import.meta.dir;
const dist = join(root, "dist");
const genPath = join(root, "server", "build-info.ts");
const stub = readFileSync(genPath, "utf8");
const binPath = join(root, "server", "output-bin.ts");
const binStub = readFileSync(binPath, "utf8");

// The names are the release assets. They must never be a name the legacy desktop app's updater looks for
// (Dreepy.exe, Dreepy-x86_64.AppImage, Dreepy-aarch64.AppImage, Dreepy-macos-x64, Dreepy-macos-arm64): see ARCHITECTURE.md, Releases.
const TARGETS = {
  linux: [
    { target: "bun-linux-x64", file: "DreepyHelper-linux-x64" },
    { target: "bun-linux-arm64", file: "DreepyHelper-linux-arm64" },
  ],
  macos: [
    { target: "bun-darwin-arm64", file: "DreepyHelper-macos-arm64" },
    { target: "bun-darwin-x64", file: "DreepyHelper-macos-x64" },
  ],
};
type Os = keyof typeof TARGETS;
const args = process.argv.slice(2);
const wanted = !args.length || args.includes("all") ? Object.keys(TARGETS) : args;
const unknown = wanted.filter((os) => !(os in TARGETS));
if (unknown.length) throw new Error(`unknown target ${unknown.join(", ")}; use linux, macos or all`);

// Which version this is (`--version`).
const git = (...a: string[]) => Bun.spawnSync(["git", ...a], { cwd: root }).stdout.toString().trim();
const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version as string;
const buildInfo = { version, commit: git("rev-parse", "HEAD"), time: Number(git("show", "-s", "--format=%ct", "HEAD")) };
if (!/^[0-9a-f]{40}$/.test(buildInfo.commit) || !Number.isInteger(buildInfo.time)) throw new Error("the build needs a git checkout to know its commit");

/** The output program for a helper, or null (then that helper plays no bit-perfect, and says so). */
function outputFor(target: string): string | null {
  const arch = target === "bun-linux-x64" ? "x64" : target === "bun-linux-arm64" ? "arm64" : null;
  if (!arch) return null; // not Linux
  const given = process.env[`DREEPY_OUTPUT_LINUX_${arch.toUpperCase()}`];
  if (given) { if (!existsSync(given)) throw new Error(`no output program at ${given}`); return given; }
  if (process.platform !== "linux" || process.arch !== arch) { console.warn(`  without bit-perfect playback: it is not built for ${arch} here`); return null; }
  const crate = join(root, "helper", "bitperfect");
  const cargo = Bun.spawnSync(["cargo", "build", "--release", "--locked"], { cwd: crate, stdout: "inherit", stderr: "inherit" });
  if (cargo.exitCode !== 0) throw new Error("the output program did not build (it needs Rust, and the ALSA, PipeWire and D-Bus headers)");
  return join(crate, "target", "release", "dreepy-output");
}
try {
  writeFileSync(genPath, `export const build: { version: string; commit: string; time: number } | null = ${JSON.stringify(buildInfo)};\n`);
  for (const { target, file } of wanted.flatMap((os) => TARGETS[os as Os])) {
    console.log(`compiling ${file}...`);
    const output = outputFor(target);
    writeFileSync(binPath, output ? `import bin from ${JSON.stringify(output)} with { type: "file" };\nexport const OUTPUT_BIN: string | null = bin;\n` : binStub);
    const proc = Bun.spawnSync(
      ["bun", "build", "--compile", "--minify", `--target=${target}`, join(root, "server", "main.ts"), "--outfile", join(dist, file)],
      { cwd: root, stdout: "inherit", stderr: "inherit" },
    );
    if (proc.exitCode !== 0) throw new Error(`compile failed for ${target} (exit ${proc.exitCode})`);
  }
} finally {
  writeFileSync(genPath, stub);
  writeFileSync(binPath, binStub);
}
console.log("done: " + dist);
