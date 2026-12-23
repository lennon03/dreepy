// The loudness of a song over time, for the seek bars of the phone's player: one byte of RMS level per half second, kept with the
// song. FLAC and WAV are decoded in pieces, so a long hi-res file takes the memory of one piece; other formats only up to a size.
import type { LoudnessProfile } from "../../../shared/types";

export const WAVE_SEC = 0.5;
const RATE = 8000; // plenty for a level, and small
const PIECE = 8 * 1024 * 1024;
/** What is decoded whole (MP3, M4A, Ogg): above this a plain track is shown. */
export const WHOLE_MAX_SEC = 15 * 60, WHOLE_MAX_BYTES = 150 * 1024 * 1024;

/** dB from -60, in quarters. */
const byteOf = (energy: number) => Math.max(0, Math.min(255, Math.round((10 * Math.log10(energy + 1e-12) + 60) * 4)));
const dbOf = (byte: number) => byte / 4 - 60;

/** Takes PCM in order, in any piece sizes. */
export function waveWriter(rate: number) {
  const per = Math.round(rate * WAVE_SEC), out: number[] = [];
  let sum = 0, n = 0;
  return {
    push(channels: Float32Array[]) {
      const len = channels[0]?.length ?? 0;
      for (let i = 0; i < len; i++) {
        let e = 0;
        for (const c of channels) e += c[i]! * c[i]!;
        sum += e / channels.length;
        if (++n === per) { out.push(byteOf(sum / n)); sum = n = 0; }
      }
    },
    finish(): Uint8Array {
      if (n) out.push(byteOf(sum / n));
      sum = n = 0;
      return Uint8Array.from(out);
    },
  };
}

/** The same from a loudness profile (an Atmos song's measure). -99 there is silence. */
export function waveOfProfile(p: LoudnessProfile): Uint8Array {
  const m = p.frames.momentary, step = Math.round(WAVE_SEC / p.hopSec), out: number[] = [];
  for (let i = 0; i < m.length; i += step) {
    const part = m.slice(i, i + step);
    out.push(byteOf(part.reduce((s, v) => s + 10 ** (v / 10), 0) / part.length));
  }
  return Uint8Array.from(out);
}

/** `count` bar heights, 0.06 to 1: the loudest at the top, 24 dB below it at the floor. */
export function barsOf(wave: Uint8Array, count: number): number[] {
  const db: number[] = [];
  for (let i = 0; i < count; i++) {
    const a = Math.floor((i * wave.length) / count), z = Math.max(a + 1, Math.floor(((i + 1) * wave.length) / count));
    let e = 0;
    for (let j = a; j < z; j++) e += 10 ** (dbOf(wave[j] ?? 0) / 10);
    db.push(10 * Math.log10(e / (z - a)));
  }
  const top = Math.max(-36, ...db); // not normalised up from silence
  return db.map((v) => Math.max(0.06, Math.max(0, Math.min(1, (v - top + 24) / 24)) ** 1.4));
}

// ---------- pieces ----------
export interface Bytes { size: number; slice(from: number, to: number): { arrayBuffer(): Promise<ArrayBuffer> } }
const bytes = async (f: Bytes, from: number, to: number) => new Uint8Array(await f.slice(from, Math.min(f.size, to)).arrayBuffer());
const join = (a: Uint8Array, b: Uint8Array) => { const out = new Uint8Array(a.length + b.length); out.set(a); out.set(b, a.length); return out; };
const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));

/** A way to cut a file: `head` in front of each piece makes it a file of its own; the audio is from `from` to `end`. */
export interface Cut { head: (length: number) => Uint8Array; from: number; end: number; /** Where the last piece start inside `b` is; 0: none. */ last: (b: Uint8Array) => number }

/** The CRC-8 (poly 7) that ends a FLAC frame's header. */
function crc8(b: Uint8Array, from: number, to: number) {
  let c = 0;
  for (let i = from; i < to; i++) { c ^= b[i]!; for (let k = 0; k < 8; k++) c = c & 0x80 ? ((c << 1) ^ 7) & 0xff : (c << 1) & 0xff; }
  return c;
}
/** A FLAC frame header starts at `i`: the sync code, sane fields and its CRC. */
export function flacFrame(b: Uint8Array, i: number): boolean {
  if (b[i] !== 0xff || (b[i + 1]! & 0xfe) !== 0xf8 || i + 6 > b.length) return false;
  const size = b[i + 2]! >> 4, rate = b[i + 2]! & 15, ch = b[i + 3]! >> 4;
  if (!size || rate === 15 || ch > 10 || b[i + 3]! & 1 || ((b[i + 3]! >> 1) & 7) === 3) return false;
  let at = i + 4;
  const first = b[at]!; // the frame number, coded as UTF-8
  let more = 0;
  while (more < 7 && first & (0x80 >> more)) more++;
  if (more === 1 || first === 0xff) return false;
  at += Math.max(1, more) + (size === 6 ? 1 : size === 7 ? 2 : 0) + (rate === 12 ? 1 : rate > 12 ? 2 : 0);
  return at < b.length && crc8(b, i, at) === b[at];
}

async function flac(f: Bytes): Promise<Cut | null> {
  let at = 0;
  const start = await bytes(f, 0, 10);
  if (ascii(start, 0, 3) === "ID3") at = 10 + ((start[6]! << 21) | (start[7]! << 14) | (start[8]! << 7) | start[9]!);
  if (ascii(await bytes(f, at, at + 4), 0, 4) !== "fLaC") return null;
  at += 4;
  let info: Uint8Array | null = null;
  for (;;) {
    const h = await bytes(f, at, at + 4);
    if (h.length < 4) return null;
    const len = (h[1]! << 16) | (h[2]! << 8) | h[3]!;
    if ((h[0]! & 127) === 0) info = await bytes(f, at + 4, at + 4 + len);
    at += 4 + len;
    if (h[0]! & 128) break;
  }
  if (!info || info.length !== 34) return null;
  const si = info.slice();
  si[13]! &= 0xf0; si.fill(0, 14, 34); // the length and checksum of the whole song: not of a piece
  const head = join(new Uint8Array([0x66, 0x4c, 0x61, 0x43, 0x80, 0, 0, 34]), si);
  return { head: () => head, from: at, end: f.size, last: (b) => { for (let i = b.length - 6; i > 0; i--) if (flacFrame(b, i)) return i; return 0; } };
}

async function wav(f: Bytes): Promise<Cut | null> {
  const start = await bytes(f, 0, 12);
  if (ascii(start, 0, 4) !== "RIFF" || ascii(start, 8, 4) !== "WAVE") return null;
  let fmt: Uint8Array | null = null, at = 12;
  while (at + 8 <= f.size) {
    const h = await bytes(f, at, at + 8), id = ascii(h, 0, 4), len = new DataView(h.buffer, h.byteOffset).getUint32(4, true);
    if (id === "fmt ") fmt = await bytes(f, at, at + 8 + len + (len & 1));
    if (id === "data") {
      if (!fmt) return null;
      const align = new DataView(fmt.buffer, fmt.byteOffset).getUint16(20, true) || 1, chunk = fmt;
      const head = (n: number) => {
        const out = new Uint8Array(12 + chunk.length + 8), v = new DataView(out.buffer);
        out.set(start); out.set(chunk, 12); out.set([100, 97, 116, 97], 12 + chunk.length);
        v.setUint32(4, out.length - 8 + n, true); v.setUint32(out.length - 4, n, true);
        return out;
      };
      return { head, from: at + 8, end: Math.min(f.size, at + 8 + len), last: (b) => b.length - (b.length % align) };
    }
    at += 8 + len + (len & 1);
  }
  return null;
}

export type Decode = (file: ArrayBuffer) => Promise<{ channels: Float32Array[]; rate: number }>;

const decode8k: Decode = async (data) => {
  const a = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(data);
  return { channels: Array.from({ length: a.numberOfChannels }, (_, i) => a.getChannelData(i)), rate: a.sampleRate };
};

/** The levels of a song's file; null when it is too big to decode here. */
export async function waveOfFile(f: Bytes, format: string, durationSec: number, decode: Decode = decode8k, piece = PIECE): Promise<Uint8Array | null> {
  let w: ReturnType<typeof waveWriter> | null = null;
  const take = async (data: Uint8Array) => {
    const got = await decode(data.buffer as ArrayBuffer);
    (w ??= waveWriter(got.rate)).push(got.channels);
  };
  const cut = format === "flac" ? await flac(f) : format === "wav" ? await wav(f) : null;
  if (cut) {
    for (let at = cut.from; at < cut.end; ) {
      const b = await bytes(f, at, Math.min(cut.end, at + piece));
      const n = at + b.length >= cut.end ? b.length : cut.last(b);
      if (!n) return null;
      await take(join(cut.head(n), b.subarray(0, n)));
      at += n;
    }
  } else {
    if (f.size > WHOLE_MAX_BYTES || durationSec > WHOLE_MAX_SEC) return null;
    await take(await bytes(f, 0, f.size));
  }
  return (w as ReturnType<typeof waveWriter> | null)?.finish() ?? null;
}
