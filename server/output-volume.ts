// The volume of the sink that belongs to the device Direct to DAC opens (Linux). Exclusive ALSA goes past PipeWire's volume, so the
// helper applies it (server/output.ts, shared/direct.ts). READ ONLY, as linux-volume.ts.
import { readlinkSync } from "node:fs";
import { standIn } from "../shared/direct";
import type { WindowsVolume as SystemVolume } from "../shared/types";
import { parseWpctl, readOnce, readSink, run } from "./linux-volume";

export type ReadVolume = () => Promise<SystemVolume | null>;

/** The name of the sink of ALSA card `card`, device `device`, in `pactl list sinks` output, or null. */
export function sinkOfCard(listing: string, card: string, device: string): string | null {
  for (const block of listing.split(/^Sink #/m)) {
    const prop = (key: string) => new RegExp(`^\\s*(?:api\\.)?alsa\\.(?:pcm\\.)?${key} = "(\\d+)"`, "m").exec(block)?.[1];
    if (prop("card") === card && (prop("device") ?? device) === device) return /^\s*Name: (\S+)/m.exec(block)?.[1] ?? null;
  }
  return null;
}

/** The device's own sink, found while the device is still free: null picks the default one, else the program's "hw:CARD=id,DEV=n". */
async function ownSink(device: string | null): Promise<ReadVolume | null> {
  if (device === null) {
    const name = /^Default Sink: (\S+)/m.exec((await run(["pactl", "info"])) ?? "")?.[1];
    if (name) return () => readSink(name);
    const id = /^id (\d+)/.exec((await run(["wpctl", "inspect", "@DEFAULT_AUDIO_SINK@"])) ?? "")?.[1];
    return id ? async () => parseWpctl((await run(["wpctl", "get-volume", id])) ?? "") : null;
  }
  const at = /CARD=([^,]+),DEV=(\d+)/.exec(device);
  if (!at) return null;
  let card: string | undefined;
  try { card = /card(\d+)$/.exec(readlinkSync(`/proc/asound/${at[1]}`))?.[1]; } catch { return null; }
  const name = card && sinkOfCard((await run(["pactl", "list", "sinks"])) ?? "", card, at[2]!);
  return name ? () => readSink(name) : null;
}

/** Reads the volume of the device's own sink, and once that is gone (the device is held), what standIn makes of the default one. */
export async function deviceVolume(device: string | null): Promise<ReadVolume> {
  const own = await ownSink(device);
  if (!own) return async () => null;
  let last: SystemVolume | null = null, first: SystemVolume | null = null;
  return async () => {
    const v = await own();
    if (v) { first = null; return (last = v); }
    const other = last && (await readOnce());
    return other ? standIn(last!, (first ??= other), other) : null;
  };
}
