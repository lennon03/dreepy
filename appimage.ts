// Packs a Linux binary as an AppImage: the static type2 runtime followed by a squashfs image. No appimagetool.
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const RUNTIME_URL = "https://github.com/AppImage/type2-runtime/releases/download/20251108/";
const RUNTIMES = {
  x86_64: "2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d",
  aarch64: "00cbdfcf917cc6c0ff6d3347d59e0ca1f7f45a6df1a428a0d6d8a78664d87444",
};
export type AppImageArch = keyof typeof RUNTIMES;

const sha256 = (b: Uint8Array) => new Bun.CryptoHasher("sha256").update(b).digest("hex");

async function runtime(root: string, arch: AppImageArch): Promise<Uint8Array> {
  const dir = join(root, "node_modules", ".cache", "appimage");
  const file = join(dir, `runtime-${arch}`);
  if (existsSync(file)) {
    const b = new Uint8Array(readFileSync(file));
    if (sha256(b) === RUNTIMES[arch]) return b;
  }
  const res = await fetch(`${RUNTIME_URL}runtime-${arch}`);
  if (!res.ok) throw new Error(`could not download the AppImage runtime (${res.status})`);
  const b = new Uint8Array(await res.arrayBuffer());
  if (sha256(b) !== RUNTIMES[arch]) throw new Error(`the AppImage runtime for ${arch} does not match its checksum`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, b);
  return b;
}

/** True when this machine can pack AppImages. */
export const canPackAppImage = () => process.platform === "linux" && !!Bun.which("mksquashfs");

/** Makes `out` from the compiled binary `bin`. */
export async function makeAppImage(root: string, bin: string, arch: AppImageArch, out: string) {
  const work = join(root, "dist", `AppDir-${arch}`);
  rmSync(work, { recursive: true, force: true });
  mkdirSync(join(work, "usr", "bin"), { recursive: true });
  copyFileSync(bin, join(work, "usr", "bin", "dreepy"));
  chmodSync(join(work, "usr", "bin", "dreepy"), 0o755);
  const run = `#!/bin/sh\nHERE="\${APPDIR:-$(dirname "$(readlink -f "$0")")}"\nexec "$HERE/usr/bin/dreepy" "$@"\n`;
  writeFileSync(join(work, "AppRun"), run, { mode: 0o755 });
  chmodSync(join(work, "AppRun"), 0o755);
  writeFileSync(join(work, "dreepy.desktop"), "[Desktop Entry]\nType=Application\nName=Dreepy\nExec=dreepy\nIcon=dreepy\nCategories=AudioVideo;Audio;Player;\nTerminal=false\n");
  copyFileSync(join(root, "web", "icon.svg"), join(work, "dreepy.svg"));
  copyFileSync(join(root, "web", "icon.svg"), join(work, ".DirIcon"));

  const image = join(root, "dist", `AppDir-${arch}.squashfs`);
  rmSync(image, { force: true });
  const p = Bun.spawnSync(["mksquashfs", work, image, "-root-owned", "-noappend", "-comp", "zstd"], { stdout: "ignore", stderr: "inherit" });
  if (p.exitCode !== 0) throw new Error(`mksquashfs failed (exit ${p.exitCode})`);
  writeFileSync(out, Buffer.concat([await runtime(root, arch), readFileSync(image)]));
  chmodSync(out, 0o755);
  rmSync(image, { force: true });
  rmSync(work, { recursive: true, force: true });
}
