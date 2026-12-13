// The BRIR (binaural room impulse response) for the stereo convolution: one WAV file and its options, kept in DATA_DIR.
// The server only stores it; the browser decodes it (see web/core/engine.ts).
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR } from "./config";

export interface BrirState { name: string | null; enabled: boolean; gainDb: number }

const wavFile = join(DATA_DIR, "brir.wav");
const stateFile = join(DATA_DIR, "brir.json");
const MAX_BYTES = 15 * 1024 * 1024;

export function getBrir(): BrirState {
  let s: Partial<BrirState> = {};
  try { s = JSON.parse(readFileSync(stateFile, "utf8")); } catch {}
  const has = existsSync(wavFile);
  return {
    name: has && typeof s.name === "string" ? s.name : null,
    enabled: has && s.enabled === true,
    gainDb: typeof s.gainDb === "number" && Number.isFinite(s.gainDb) ? Math.min(24, Math.max(-24, s.gainDb)) : 0,
  };
}

function save(s: BrirState) { writeFileSync(stateFile, JSON.stringify(s)); }

export function putBrirOptions(p: { enabled?: unknown; gainDb?: unknown }): BrirState {
  const s = getBrir();
  if (typeof p.enabled === "boolean") s.enabled = p.enabled && s.name !== null;
  if (typeof p.gainDb === "number" && Number.isFinite(p.gainDb)) s.gainDb = Math.min(24, Math.max(-24, p.gainDb));
  save(s);
  return s;
}

/** Stores a new file; switches the option on (the user just chose it). */
export function setBrirFile(name: string, bytes: Uint8Array): BrirState {
  if (bytes.length < 44 || bytes.length > MAX_BYTES) throw new Error("The file is empty or larger than 15 MB");
  const tag = (o: number) => String.fromCharCode(...bytes.subarray(o, o + 4));
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("Not a WAV file");
  writeFileSync(wavFile, bytes);
  const s = { ...getBrir(), name: name.slice(0, 200) || "impulse.wav", enabled: true };
  save(s);
  return s;
}

export function removeBrir(): BrirState {
  rmSync(wavFile, { force: true });
  const s = { ...getBrir(), name: null, enabled: false };
  save(s);
  return s;
}

export const brirFile = () => (existsSync(wavFile) ? Bun.file(wavFile) : null);
