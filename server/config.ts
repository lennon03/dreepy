import { join } from "node:path";
import { existsSync, mkdirSync, renameSync } from "node:fs";
import { homedir } from "node:os";

function dataRoot(): string {
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support");
  if (process.platform === "linux") return process.env.XDG_DATA_HOME || join(homedir(), ".local", "share");
  return process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local");
}

/** The data folder was once called SoundEqualVolume: it is moved over once, or still used while it cannot be moved. */
function dataDir(): string {
  const dir = join(dataRoot(), "Dreepy"), old = join(dataRoot(), "SoundEqualVolume");
  if (existsSync(dir) || !existsSync(old)) return dir;
  try { renameSync(old, dir); return dir; } catch { return old; }
}

/** Where the helper keeps `global.json`. Tests set `DREEPY_HELPER_DATA` (or the older `SEV_DATA_DIR`) to a throwaway folder. */
export const DATA_DIR = process.env.DREEPY_HELPER_DATA || process.env.SEV_DATA_DIR || dataDir();
mkdirSync(DATA_DIR, { recursive: true });
