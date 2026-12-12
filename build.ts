import { join } from "node:path";
import { mkdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { buildWeb } from "./build-web";

const root = import.meta.dir;
const dist = join(root, "dist");
const webDir = join(dist, "web");
const genPath = join(root, "server", "embedded.gen.ts");
const stub = readFileSync(join(root, "server", "embedded.stub.txt"), "utf8");

rmSync(dist, { recursive: true, force: true });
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
writeFileSync(genPath, `${imports.join("\n")}\nexport const embedded: { web: Record<string, { type: string; file: string }>; data: Record<string, string> } | null = {\n web: {\n${webLines.join("\n")}\n },\n data: {\n${dataLines.join("\n")}\n },\n};\n`);

try {
  console.log("compiling exe...");
  const proc = Bun.spawnSync(
    ["bun", "build", "--compile", "--windows-hide-console", join(root, "server", "main.ts"), "--outfile", join(dist, "SoundEqualVolume.exe")],
    { cwd: root, stdout: "inherit", stderr: "inherit" },
  );
  if (proc.exitCode !== 0) throw new Error("compile failed (exit " + proc.exitCode + ")");
} finally {
  writeFileSync(genPath, stub);
}
console.log("done: dist/SoundEqualVolume.exe");
