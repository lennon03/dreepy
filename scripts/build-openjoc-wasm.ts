// `bun scripts/build-openjoc-wasm.ts [path-to-openjoc-checkout]`: builds OpenJOC's wasm bridge (HRTF embedded and external) into vendor/openjoc/.
// Only vendor/openjoc/openjoc.wasm (the external build), BUILD.json and the patches applied to the checkout are committed; the rest is ignored by git.
// With no path it clones the pinned commit into a temp dir. Needs git, cargo and the wasm32-unknown-unknown rust target; wasm-opt is used if it is on PATH.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync as gz } from "node:zlib";

const PINNED = "f83b8fac2d3953966fb987df13850bf15408d7b7";
const REPO = "https://github.com/chyinan/OpenJOC";
const ASSET = "crates/openjoc-sofa/assets/sadie-ii-d1-ku100.ojhrtf";
const out = join(import.meta.dir, "..", "vendor", "openjoc");

function run(cmd: string[], cwd?: string): string {
  console.log("$ " + cmd.join(" "));
  const r = Bun.spawnSync(cmd, { cwd, stdout: "pipe", stderr: "inherit" });
  if (r.exitCode !== 0) { console.error(`failed (${r.exitCode}): ${cmd.join(" ")}`); process.exit(1); }
  return r.stdout.toString().trim();
}

let src = process.argv[2] ? resolve(process.argv[2]) : "";
let temp = "";
if (!src) {
  temp = mkdtempSync(join(tmpdir(), "openjoc-"));
  src = join(temp, "src");
  run(["git", "clone", REPO, src]);
  run(["git", "checkout", PINNED], src);
}
if (!existsSync(join(src, "crates", "openjoc-wasm"))) { console.error("not an OpenJOC checkout: " + src); process.exit(1); }
const commit = run(["git", "rev-parse", "HEAD"], src);
if (process.argv[2] && commit !== PINNED) console.warn(`warning: checkout is ${commit}, pinned is ${PINNED}`);

// Dreepy's changes, applied in this order:
// - the level, size and own samples of each object for the Spatial audio view, isolating objects or speakers, the 9.1.6 virtual layout, and the head turner (the virtual speakers on their own, and OpenJOC's listener orientation over them). Without those options the sound is the same bit for bit.
// - the inverse transform, the QMF bank and the head model's convolution done by FFT, several times faster; the PCM differs by rounding only (about 1e-16).
const PATCHES = ["object-levels.patch", "fast-transforms.patch"];
if (!readFileSync(join(src, "crates/openjoc-wasm/src/ffi.rs"), "utf8").includes("object_levels_ptr")) run(["git", "apply", join(out, PATCHES[0]!)], src);
if (!existsSync(join(src, "crates/openjoc-render/src/fft_fir.rs"))) run(["git", "apply", join(out, PATCHES[1]!)], src);

const base = ["cargo", "build", "-p", "openjoc-wasm", "--release", "--locked", "--target", "wasm32-unknown-unknown"];
const builds = [
  { name: "embedded", args: [], features: "default (embedded-builtin-hrtf)" },
  { name: "external", args: ["--no-default-features", "--features", "external-builtin-hrtf-assets"], features: "external-builtin-hrtf-assets (no default features)" },
];
const built = join(src, "target", "wasm32-unknown-unknown", "release", "openjoc_wasm.wasm");
mkdirSync(out, { recursive: true });

const hasOpt = Bun.spawnSync(["wasm-opt", "--version"], { stdout: "ignore", stderr: "ignore" }).exitCode === 0;
const optFlags = ["-O3", "--enable-bulk-memory", "--enable-sign-ext", "--enable-nontrapping-float-to-int", "--enable-mutable-globals"];
const files: Record<string, { bytes: number; gzip9: number }> = {};
const commands: string[] = [];
function record(file: string) {
  const data = readFileSync(join(out, file));
  files[file] = { bytes: data.length, gzip9: gz(data, { level: 9 }).length };
}

for (const b of builds) {
  const cmd = [...base, ...b.args];
  run(cmd, src);
  commands.push(cmd.join(" "));
  copyFileSync(built, join(out, `openjoc-${b.name}.wasm`));
  record(`openjoc-${b.name}.wasm`);
  if (hasOpt) {
    const o = ["wasm-opt", ...optFlags, join(out, `openjoc-${b.name}.wasm`), "-o", join(out, `openjoc-${b.name}.opt.wasm`)];
    run(o);
    commands.push(o.join(" ").replaceAll(out, "vendor/openjoc")); // paths as seen from the repo, not this machine
    record(`openjoc-${b.name}.opt.wasm`);
  }
}
// The one file the app ships (and git keeps): the external-HRTF module, optimised when wasm-opt is there.
copyFileSync(join(out, hasOpt ? "openjoc-external.opt.wasm" : "openjoc-external.wasm"), join(out, "openjoc.wasm"));
record("openjoc.wasm");
copyFileSync(join(src, ASSET), join(out, "sadie-ii-d1-ku100.ojhrtf"));
record("sadie-ii-d1-ku100.ojhrtf");

writeFileSync(join(out, "BUILD.json"), JSON.stringify({
  openjocCommit: commit,
  patches: PATCHES.map((p) => `vendor/openjoc/${p}`),
  rustc: run(["rustc", "-V"]),
  target: "wasm32-unknown-unknown",
  features: Object.fromEntries(builds.map((b) => [b.name, b.features])),
  commands,
  ships: "openjoc.wasm is the external build (the head models are downloaded at run time, see shared/openjoc-hrtf.ts)",
  hrtfAsset: `${ASSET} (copied from the checkout; upstream ships it prebuilt)`,
  wasmOpt: hasOpt ? run(["wasm-opt", "--version"]) : "not used",
  files,
}, null, 2) + "\n");
if (temp) rmSync(temp, { recursive: true, force: true });
console.log("done: " + out);
for (const [f, s] of Object.entries(files)) console.log(`  ${f}: ${s.bytes} bytes, ${s.gzip9} gzip -9`);
