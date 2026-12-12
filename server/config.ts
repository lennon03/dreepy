import { join } from "node:path";
import { existsSync, mkdirSync, renameSync } from "node:fs";
import { homedir } from "node:os";

export const PORT = Number(process.env.SEV_PORT) || 4477;
export const HOST = "127.0.0.1";
export const NO_WINDOW = process.argv.includes("--no-window");
export const DEV = process.argv.includes("--dev");

function dataRoot(): string {
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support");
  if (process.platform === "linux") return process.env.XDG_DATA_HOME || join(homedir(), ".local", "share");
  return process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local");
}

/** The app was called SoundEqualVolume: its data folder is moved over once, or still used while it cannot be moved. */
function dataDir(): string {
  const dir = join(dataRoot(), "Dreepy"), old = join(dataRoot(), "SoundEqualVolume");
  if (existsSync(dir) || !existsSync(old)) return dir;
  try { renameSync(old, dir); return dir; } catch { return old; }
}

export const DATA_DIR = process.env.SEV_DATA_DIR || dataDir();
mkdirSync(DATA_DIR, { recursive: true });
