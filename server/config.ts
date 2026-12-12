import { join } from "node:path";
import { mkdirSync } from "node:fs";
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

export const DATA_DIR = process.env.SEV_DATA_DIR || join(dataRoot(), "SoundEqualVolume");
mkdirSync(DATA_DIR, { recursive: true });
