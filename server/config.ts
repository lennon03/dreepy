import { join } from "node:path";
import { mkdirSync } from "node:fs";

export const PORT = Number(process.env.SEV_PORT) || 4477;
export const HOST = "127.0.0.1";
export const NO_WINDOW = process.argv.includes("--no-window");
export const DEV = process.argv.includes("--dev");

export const DATA_DIR =
  process.env.SEV_DATA_DIR || join(process.env.LOCALAPPDATA || join(process.env.USERPROFILE || ".", "AppData", "Local"), "SoundEqualVolume");
mkdirSync(DATA_DIR, { recursive: true });
