import { join } from "node:path";
import { mkdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { buildWeb } from "./build-web";
import { fixExeIcon } from "./fix-exe-icon";
import { fetchRsgain, RSGAIN_VERSION } from "./vendor-rsgain";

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
// The embedded list differs per platform only in which rsgain it carries.
async function writeGenerated(platform: string) {
  const rsgain = await fetchRsgain(platform);
  const files = Object.entries(rsgain ?? {});
  const toolImports = files.map(([, path], i) => `import r${i} from ${JSON.stringify("../" + path.slice(root.length + 1).replace(/\\/g, "/"))} with { type: "file" };`);
  const tool = rsgain ? `{ version: ${JSON.stringify(RSGAIN_VERSION)}, files: { ${files.map(([name], i) => `${JSON.stringify(name)}: r${i}`).join(", ")} } }` : "null";
  writeFileSync(genPath, `${[...imports, ...toolImports].join("\n")}\nexport const embedded: { web: Record<string, { type: string; file: string }>; data: Record<string, string>; rsgain: { version: string; files: Record<string, string> } | null } | null = {\n web: {\n${webLines.join("\n")}\n },\n data: {\n${dataLines.join("\n")}\n },\n rsgain: ${tool},\n};\n`);
}

try {
  for (const { target, file } of wanted.flatMap((os) => TARGETS[os as Os])) {
    console.log(`compiling ${file}...`);
    await writeGenerated(target.replace("bun-", ""));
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
} finally {
  writeFileSync(genPath, stub);
}
console.log("done: " + dist);
