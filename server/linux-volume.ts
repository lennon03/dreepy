// Linux default output volume, READ ONLY. `pactl` (PulseAudio, and PipeWire through pipewire-pulse) reports dB
// itself; `wpctl` (PipeWire) is the fallback. Only "get" commands are ever run.
import type { WindowsVolume as SystemVolume } from "../shared/types";

const MIN_DB = -96; // shown for volume 0, which the tools report as -inf
const UNAVAILABLE: SystemVolume = { available: false, db: 0, scalar: 1, muted: false, minDb: MIN_DB, maxDb: 0 };
const POLL_MS = 500; // each read starts a process

const reading = (db: number, scalar: number, muted: boolean): SystemVolume => ({
  available: true,
  db: Math.round(Math.max(MIN_DB, db) * 100) / 100,
  scalar: Math.round(scalar * 1000) / 1000,
  muted,
  minDb: MIN_DB,
  maxDb: 0,
});

/** `pactl get-sink-volume` and `get-sink-mute` output. Channels are averaged. */
export function parsePactl(volume: string, mute: string): SystemVolume | null {
  const found = [...volume.matchAll(/(\d+)%\s*\/\s*(-inf|-?\d+(?:\.\d+)?)\s*dB/g)];
  if (!found.length) return null;
  const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
  const db = mean(found.map((m) => (m[2] === "-inf" ? MIN_DB : Number(m[2]))));
  return reading(db, mean(found.map((m) => Number(m[1]) / 100)), /:\s*yes/i.test(mute));
}

/** `wpctl get-volume` output, "Volume: 0.40 [MUTED]". Its number is cubic: amplitude = volume^3. */
export function parseWpctl(out: string): SystemVolume | null {
  const m = /Volume:\s*(\d+(?:\.\d+)?)/.exec(out);
  if (!m) return null;
  const v = Number(m[1]);
  return reading(v > 0 ? 60 * Math.log10(v) : MIN_DB, v, out.includes("[MUTED]"));
}

export async function run(cmd: string[]): Promise<string | null> {
  try {
    // LC_ALL=C: keep the words and decimal points untranslated
    const p = Bun.spawn(cmd, { stdin: "ignore", stdout: "pipe", stderr: "ignore", env: { ...process.env, LC_ALL: "C" }, timeout: 2000 });
    const out = await new Response(p.stdout).text();
    return (await p.exited) === 0 ? out : null;
  } catch {
    return null; // not installed
  }
}

/** A PulseAudio sink by name; null: it cannot be read. */
export async function readSink(name: string): Promise<SystemVolume | null> {
  const volume = await run(["pactl", "get-sink-volume", name]);
  return volume === null ? null : parsePactl(volume, (await run(["pactl", "get-sink-mute", name])) ?? "");
}

export async function readOnce(): Promise<SystemVolume | null> {
  const v = await readSink("@DEFAULT_SINK@");
  if (v) return v;
  const out = await run(["wpctl", "get-volume", "@DEFAULT_AUDIO_SINK@"]);
  return out === null ? null : parseWpctl(out);
}

let current: SystemVolume = UNAVAILABLE;
let started = false;

export function getLinuxVolume(): SystemVolume { return current; }

export function startLinuxVolume(onChange: (v: SystemVolume) => void): void {
  if (started) return;
  started = true;
  const poll = async () => {
    const next = (await readOnce()) ?? UNAVAILABLE;
    if (JSON.stringify(next) !== JSON.stringify(current)) { current = next; onChange(current); }
    setTimeout(poll, POLL_MS); // only after this read ended, so reads never pile up
  };
  void poll();
}
