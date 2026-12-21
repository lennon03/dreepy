// Helpers for the spatial tests: the reference WAV from one decoder that never restarts.
import type { OpenJoc } from "../openjoc";
import type { Units } from "./units";

const rate = 48000;
export function header(total: number): Uint8Array {
  const b = new Uint8Array(44), v = new DataView(b.buffer), s = (o: number, t: string) => [...t].forEach((c, i) => (b[o + i] = c.charCodeAt(0)));
  s(0, "RIFF"); v.setUint32(4, 36 + total * 8, true); s(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 3, true); v.setUint16(22, 2, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 8, true); v.setUint16(32, 8, true); v.setUint16(34, 32, true); s(36, "data"); v.setUint32(40, total * 8, true);
  return b;
}

/** The whole WAV from one decoder that never restarts: WAV sample t = output sample t + latency, zero-padded to the song's length. */
export function reference(joc: OpenJoc, opts: Parameters<OpenJoc["create"]>[0], u: Units, file: Uint8Array): Uint8Array<ArrayBuffer> {
  const d = joc.create(opts);
  const L = d.latencySamples, out = new Float32Array(u.totalSamples * 2);
  const put = (p: { channelData: Float32Array[]; samplesDecoded: number; ptsSamples?: number }, at: number) => {
    for (let i = 0; i < p.samplesDecoded; i++) {
      const t = at + i - L;
      if (t >= 0 && t < u.totalSamples) { out[t * 2] = p.channelData[0]![i]!; out[t * 2 + 1] = p.channelData[1]![i]!; }
    }
    return at + p.samplesDecoded;
  };
  let end = 0;
  for (let a = 0; a < u.count; a++) {
    const p = d.decodePacket(file.subarray(u.offsets[a], u.offsets[a]! + u.sizes[a]!), a * 1536, a === 0);
    if (p.samplesDecoded) end = put(p, p.ptsSamples!);
  }
  put(d.flush(), end);
  d.free();
  const wav = new Uint8Array(44 + out.byteLength);
  wav.set(header(u.totalSamples)); wav.set(new Uint8Array(out.buffer), 44);
  return wav;
}

export async function bytesOf(r: { body: ReadableStream<Uint8Array> | null }): Promise<Uint8Array> {
  return new Uint8Array(await new Response(r.body).arrayBuffer());
}

