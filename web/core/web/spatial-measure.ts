// Measuring an Atmos song in parts (web/core/web/spatial-client.ts hands them to its workers): a part is decoded in the render that
// will play and analysed per 100 ms, and the parts' hops give the song's ReplayGain and the loudness lab's profile, the same as in
// one go. Pure, so it is unit-tested.
import { HOP_SEC, LoudnessAnalyzer, NO_READING, type Hop } from "../../../shared/loudness";
import type { SpatialRender } from "../../../shared/openjoc";
import type { LoudnessProfile } from "../../../shared/types";
import { spatialWav, type DecoderPool } from "../../../shared/spatial/stream";
import type { Reader, Units } from "../../../shared/spatial/units";
import { peakDbOf } from "./measuring";

/** One part: samples `first` (on a hop) up to `end` (not included). */
export interface Part { first: number; end: number }
export type PartRequest = { file: File; units: Units; render: SpatialRender; part: Part };
export type PartReply = { ok: true; hops: Hop[] } | { ok: false; error: string };
export interface SpatialMeasure { gain: number; lufs: number; peakDb: number | null; render: SpatialRender; profile: LoudnessProfile }

const PART_SEC = 20;
const RUN_IN = 5; // hops analysed before a part and dropped, so its filters have settled
const REFERENCE = -18; // ReplayGain 2.0
const hopOf = (u: Units) => Math.round(u.sampleRate * HOP_SEC);

export function partsOf(u: Units): Part[] {
  const size = hopOf(u) * Math.round(PART_SEC / HOP_SEC), out: Part[] = [];
  for (let at = 0; at < u.totalSamples; at += size) out.push({ first: at, end: Math.min(u.totalSamples, at + size) });
  return out;
}

export async function measurePart(read: Reader, units: Units, pool: DecoderPool, part: Part): Promise<Hop[]> {
  const hop = hopOf(units), from = Math.max(0, part.first - RUN_IN * hop);
  const { body } = spatialWav({ units, read, pool, start: 44 + from * 8, end: 44 + part.end * 8 - 1, eager: true });
  const an = new LoudnessAnalyzer(units.sampleRate, 2), reader = body!.getReader();
  for (let r = await reader.read(); !r.done; r = await reader.read()) an.pushInterleaved(new Float32Array(r.value.buffer, r.value.byteOffset, r.value.byteLength / 4));
  return an.takeHops((part.first - from) / hop);
}

/** The song's measure from the hops of all its parts, in order. Throws when it is silent. */
export function joinParts(parts: Hop[][], sampleRate: number, render: SpatialRender): SpatialMeasure {
  const an = new LoudnessAnalyzer(sampleRate, 2);
  for (const p of parts) an.addHops(p);
  const lufs = an.integrated();
  if (lufs <= NO_READING) throw new Error("The song is silent, so it has no gain");
  return { gain: REFERENCE - lufs, lufs, peakDb: peakDbOf(parts.reduce((m, p) => p.reduce((a, h) => Math.max(a, h.peak), m), 0)), render, profile: an.finish() };
}
