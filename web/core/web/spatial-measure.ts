// What the measuring worker does with a message, as a plain function: decode the song in the wanted render, then its ReplayGain
// (and, when asked, the loudness lab's profile). What it needs (the decoder, the meters) is injected, so it is unit-tested.
import type { SpatialRender } from "../../../shared/openjoc";
import type { LoudnessProfile } from "../../../shared/types";
import { spatialError } from "../../../shared/spatial/config";

export interface MeasureRequest { type: "measure"; file: File; render: SpatialRender; profile: boolean; title?: string }
export type MeasureReply = { ok: true; gain: number; lufs: number; render: SpatialRender; profile?: LoudnessProfile } | { ok: false; error: string };

export interface MeasureDeps {
  decode(file: File, render: SpatialRender, onPcm: (channels: Float32Array[], sampleRate: number) => void): Promise<SpatialRender>;
  replaygain(channels: Float32Array[], sampleRate: number): Promise<{ gain: number; lufs: number } | null>;
  analyzer(sampleRate: number, channels: number): { pushPlanar(c: Float32Array[]): void; finish(): LoudnessProfile };
}

export async function measureMessage(m: MeasureRequest, deps: MeasureDeps): Promise<MeasureReply> {
  try {
    const parts: Float32Array[][] = [];
    let rate = 0, an: ReturnType<MeasureDeps["analyzer"]> | undefined;
    const render = await deps.decode(m.file, m.render, (ch, r) => {
      parts.push(ch.map((c) => c.slice())); // the decoder reuses its buffers
      rate = r;
      if (m.profile) (an ??= deps.analyzer(r, ch.length)).pushPlanar(ch);
    });
    const channels = parts[0]?.map((_, c) => {
      const out = new Float32Array(parts.reduce((n, p) => n + p[c]!.length, 0));
      let at = 0;
      for (const p of parts) { out.set(p[c]!, at); at += p[c]!.length; }
      return out;
    }) ?? [];
    if (!channels.length) return { ok: false, error: spatialError(m.title ?? "this song", "no audio could be decoded (not e-ac-3)") };
    const r = await deps.replaygain(channels, rate);
    if (!r) return { ok: false, error: "The song is silent, so it has no gain" };
    return { ok: true, gain: r.gain, lufs: r.lufs, render, ...(an ? { profile: an.finish() } : {}) };
  } catch (e) {
    return { ok: false, error: spatialError(m.title ?? "this song", e instanceof Error ? e.message : String(e)) };
  }
}
