// The rsgain embedded in a build is unpacked into the data folder, since it can only run from a real file.
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR } from "./config";
import { embedded } from "./embedded.gen";

export function bundledRsgain(): string | null {
  const exe = process.platform === "win32" ? "rsgain.exe" : "rsgain";
  if (!embedded) {
    // From source: use what a build has already downloaded.
    const arch = process.platform === "win32" ? "windows-x64" : `${process.platform}-${process.arch}`;
    const path = join(import.meta.dir, "..", "vendor", "rsgain", arch, exe);
    return existsSync(path) ? path : null;
  }
  if (!embedded.rsgain) return null;
  const dir = join(DATA_DIR, "tools", `rsgain-${embedded.rsgain.version}`);
  try {
    mkdirSync(dir, { recursive: true });
    for (const [name, source] of Object.entries(embedded.rsgain.files)) {
      const target = join(dir, name);
      const size = statSync(source).size;
      if (existsSync(target) && statSync(target).size === size) continue;
      writeFileSync(target + ".part", readFileSync(source));
      chmodSync(target + ".part", 0o755);
      renameSync(target + ".part", target);
    }
  } catch (e) {
    console.error("could not unpack rsgain:", e);
    return null;
  }
  return join(dir, exe);
}
