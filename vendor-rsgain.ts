// Build step: the official rsgain release files, downloaded into vendor/ (not committed) and checked by hash.
// NOTE: their FFmpeg includes the non-free FDK AAC decoder, so builds that embed them must not be shared.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const RSGAIN_VERSION = "3.8";
const RELEASE = `https://github.com/complexlogic/rsgain/releases/download/v${RSGAIN_VERSION}/`;
const WIN_FILES = ["rsgain.exe", "msvcp140.dll", "vcruntime140.dll", "vcruntime140_1.dll"];

interface Asset { name: string; sha256: string; files: string[] }
// No entry for Linux arm64: there is no official binary, so that build uses an installed rsgain.
export const RSGAIN_ASSETS: Record<string, Asset> = {
  "windows-x64": { name: "rsgain-3.8-win64.zip", sha256: "8923cfe3ac930b7342ceae63839dcb65b450628aa452cb8b0047fd35cb86f640", files: WIN_FILES },
  "linux-x64": { name: "rsgain-3.8-Linux.tar.xz", sha256: "4939de3b2022a50edc0751343b10a791ea8c1c9ca6505012f21413bf8de365a0", files: ["rsgain"] },
  "darwin-arm64": { name: "rsgain-3.8-macOS-arm64.zip", sha256: "cd1191600c9dffca2e95b3fb0fc69ffcff23b5e1f86cbf2601dbd4461df90838", files: ["rsgain"] },
  "darwin-x64": { name: "rsgain-3.8-macOS-x86_64.zip", sha256: "b94898127bad7c2e7d33ab33ba6d7128f9f249ada3d3c74e8953ad7c1cfb36f3", files: ["rsgain"] },
};

const hash = (bytes: Uint8Array) => new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

/** Download and unpack for one platform; returns file name -> absolute path. null if there is no binary. */
export async function fetchRsgain(platform: string): Promise<Record<string, string> | null> {
  const asset = RSGAIN_ASSETS[platform];
  if (!asset) return null;
  const vendor = join(import.meta.dir, "vendor");
  const downloads = join(vendor, "downloads");
  const out = join(vendor, "rsgain", platform);
  mkdirSync(downloads, { recursive: true });
  mkdirSync(out, { recursive: true });

  const archive = join(downloads, asset.name);
  if (!existsSync(archive) || hash(readFileSync(archive)) !== asset.sha256) {
    console.log(`downloading ${asset.name}...`);
    const res = await fetch(RELEASE + asset.name);
    if (!res.ok) throw new Error(`download failed: ${asset.name} (${res.status})`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (hash(bytes) !== asset.sha256) throw new Error(`wrong checksum for ${asset.name}`);
    writeFileSync(archive, bytes);
  }

  // The archives hold one top folder, which is stripped. Windows' own tar reads zip; GNU tar does not.
  const zip = asset.name.endsWith(".zip");
  const unpacked = join(out, "unpacked");
  mkdirSync(unpacked, { recursive: true });
  const tar = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
  const cmd = zip && process.platform === "linux" ? ["unzip", "-oq", archive] : [tar, "-xf", archive];
  if (Bun.spawnSync(cmd, { cwd: unpacked, stderr: "inherit" }).exitCode !== 0) throw new Error(`could not unpack ${asset.name}`);
  const top = [...new Bun.Glob("*").scanSync({ cwd: unpacked, onlyFiles: false })][0]!;

  const result: Record<string, string> = {};
  for (const file of [...asset.files, ...(platform === "windows-x64" ? ["LICENSE.txt", "LICENSE-CRCpp.txt"] : [])]) {
    const to = join(out, file);
    writeFileSync(to, readFileSync(join(unpacked, top, file)));
    if (file === "rsgain") chmodSync(to, 0o755);
    result[file] = to;
  }
  return result;
}
