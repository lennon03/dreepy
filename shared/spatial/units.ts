// The access units (AUs) of an E-AC-3 song, found without reading the whole file: where each one starts and how long it is.
// An AU is what OpenJOC takes per call (one MP4 sample, or one group of raw E-AC-3 frames) and is 1536 samples long.
// Pure: only a random-access reader, so it runs in a page, a service worker and Bun.

/** Reads `length` bytes at `offset`; shorter (or empty) at the end of the file. */
export type Reader = (offset: number, length: number) => Promise<Uint8Array>;
export type Units = {
  /** Byte position of each AU in the file. */
  offsets: Float64Array;
  sizes: Uint32Array;
  count: number;
  sampleRate: number;
  /** count * 1536. */
  totalSamples: number;
};
export const AU_SAMPLES = 1536;

// A read-ahead window, so walking many small boxes or frames is not one read each.
class Window {
  private at = 0;
  private buf: Uint8Array = new Uint8Array(0);
  constructor(private read: Reader, private block = 256 * 1024) {}
  async get(offset: number, length: number): Promise<Uint8Array> {
    if (offset < this.at || offset + length > this.at + this.buf.length) {
      this.buf = await this.read(offset, Math.max(length, this.block));
      this.at = offset;
    }
    const from = offset - this.at;
    return this.buf.subarray(from, from + length); // shorter than asked only at the end of the file
  }
}

const u32 = (b: Uint8Array, o: number) => ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0;
const u16 = (b: Uint8Array, o: number) => (b[o]! << 8) | b[o + 1]!;
const u64 = (b: Uint8Array, o: number) => u32(b, o) * 2 ** 32 + u32(b, o + 4);
const tag = (b: Uint8Array, o: number) => String.fromCharCode(b[o]!, b[o + 1]!, b[o + 2]!, b[o + 3]!);

/** The AU table of an MP4 / M4A (plain or fragmented) or a raw E-AC-3 stream. Throws when there is no E-AC-3 in it. */
export async function auTable(read: Reader): Promise<Units> {
  const w = new Window(read);
  const head = await w.get(0, 8);
  if (head.length < 8) throw new Error("not an E-AC-3 file");
  return head[0] === 0x0b && head[1] === 0x77 ? rawUnits(w) : mp4Units(w);
}

const done = (offsets: number[], sizes: number[], sampleRate: number): Units => ({
  offsets: Float64Array.from(offsets), sizes: Uint32Array.from(sizes), count: sizes.length, sampleRate, totalSamples: sizes.length * AU_SAMPLES,
});

// ---------- raw E-AC-3 ----------
const RATES = [48000, 44100, 32000], RATES_HALF = [24000, 22050, 16000], BLOCKS = [1, 2, 3, 6];

/**
 * Frames are found by their sync word and size. Like OpenJOC, a new AU starts at an independent substream 0 once the
 * previous AU holds 6 audio blocks; dependent substreams and the shorter frames of one 6-block set stay in the AU.
 */
async function rawUnits(w: Window): Promise<Units> {
  const offsets: number[] = [], sizes: number[] = [];
  let at = 0, start = 0, blocks = 0, rate = 0;
  for (;;) {
    const h = await w.get(at, 6);
    if (h.length < 6) break;
    if (h[0] !== 0x0b || h[1] !== 0x77) throw new Error(`E-AC-3: lost sync at byte ${at}`);
    const strmtyp = h[2]! >> 6, substream = (h[2]! >> 3) & 7, size = (((h[2]! & 7) << 8) | h[3]!) * 2 + 2;
    const fscod = h[4]! >> 6, code = (h[4]! >> 4) & 3;
    if (h[5]! >> 3 < 11 || h[5]! >> 3 > 16) throw new Error("not E-AC-3 (plain AC-3 is not supported)");
    const independent0 = strmtyp !== 1 && strmtyp !== 3 && substream === 0;
    const n = fscod === 3 ? 6 : BLOCKS[code]!;
    if (!rate) rate = (fscod === 3 ? RATES_HALF[code] : RATES[fscod]) ?? 0;
    if (independent0 && blocks >= 6 && at > start) { offsets.push(start); sizes.push(at - start); start = at; blocks = 0; }
    if (independent0) blocks += n;
    at += size;
  }
  if (at > start && blocks >= 6) { offsets.push(start); sizes.push(at - start); } // a cut-off last AU is dropped
  if (!sizes.length || !rate) throw new Error("not an E-AC-3 stream");
  return done(offsets, sizes, rate);
}

// ---------- MP4 ----------
type Box = { type: string; start: number; body: number; end: number };

/** Boxes in [from, to) of a buffer. */
function boxes(b: Uint8Array, from = 0, to = b.length): Box[] {
  const out: Box[] = [];
  for (let at = from; at + 8 <= to;) {
    let size = u32(b, at), body = at + 8;
    if (size === 1) { size = u64(b, at + 8); body = at + 16; } else if (size === 0) size = to - at;
    if (size < body - at || at + size > to) break;
    out.push({ type: tag(b, at + 4), start: at, body, end: at + size });
    at += size;
  }
  return out;
}
const child = (b: Uint8Array, p: Box, type: string, skip = 0) => boxes(b, p.body + skip, p.end).find((x) => x.type === type);

type Track = { id: number; rate: number; offsets: number[]; sizes: number[]; defaultSize: number };

async function mp4Units(w: Window): Promise<Units> {
  let moov: Uint8Array | null = null;
  let track: Track | null = null;
  const offsets: number[] = [], sizes: number[] = [];
  // top level: read only the headers; moov and each moof whole
  for (let at = 0;;) {
    const h = await w.get(at, 16);
    if (h.length < 8) break;
    let size = u32(h, 0);
    if (size === 1) { if (h.length < 16) break; size = u64(h, 8); } else if (size === 0) size = Infinity;
    const type = tag(h, 4);
    if (size < 8) break;
    if (type === "moov" || type === "moof") {
      const body = await w.get(at, size);
      if (body.length < size) break;
      if (type === "moov") {
        moov = body;
        track = findTrack(body);
        offsets.push(...track.offsets); sizes.push(...track.sizes);
      } else if (track) {
        fragment(body, at, track, offsets, sizes);
      }
    }
    if (!Number.isFinite(size)) break;
    at += size;
  }
  if (!moov || !track) throw new Error("no E-AC-3 track in the file");
  if (!sizes.length) throw new Error("the E-AC-3 track has no samples");
  return done(offsets, sizes, track.rate);
}

/** The ec-3 track of a moov: its id, rate and (for a plain file) every sample. */
function findTrack(moov: Uint8Array): Track {
  const top = boxes(moov)[0]!;
  for (const trak of boxes(moov, top.body, top.end).filter((x) => x.type === "trak")) {
    const mdia = child(moov, trak, "mdia"), minf = mdia && child(moov, mdia, "minf"), stbl = minf && child(moov, minf, "stbl");
    const stsd = stbl && child(moov, stbl, "stsd");
    if (!stbl || !stsd) continue;
    const entry = boxes(moov, stsd.body + 8, stsd.end)[0]; // version/flags + entry count, then the first sample entry
    if (!entry || entry.type !== "ec-3") continue;
    const tkhd = child(moov, trak, "tkhd")!;
    const id = u32(moov, tkhd.body + (moov[tkhd.body] === 1 ? 20 : 12));
    const rate = u16(moov, entry.body + 24) || 48000; // AudioSampleEntry: 8 + 8 + channels, bits, 2 + 2, then the 16.16 rate
    const t: Track = { id, rate, offsets: [], sizes: [], defaultSize: 0 };
    const trex = child(moov, top, "mvex");
    for (const x of trex ? boxes(moov, trex.body, trex.end).filter((b) => b.type === "trex") : []) {
      if (u32(moov, x.body + 4) === id) t.defaultSize = u32(moov, x.body + 12);
    }
    plainSamples(moov, stbl, t);
    return t;
  }
  throw new Error("no E-AC-3 track in the file");
}

/** stsz + stsc + stco/co64 of a non-fragmented track. */
function plainSamples(b: Uint8Array, stbl: Box, t: Track): void {
  const stsz = child(b, stbl, "stsz"), stsc = child(b, stbl, "stsc");
  const co = child(b, stbl, "stco") ?? child(b, stbl, "co64");
  if (!stsz || !stsc || !co) return; // an empty track of a fragmented file
  const fixed = u32(b, stsz.body + 4), n = u32(b, stsz.body + 8);
  const size = (i: number) => (fixed ? fixed : u32(b, stsz.body + 12 + i * 4));
  const chunks = u32(b, co.body + 4), wide = co.type === "co64";
  const chunkAt = (i: number) => (wide ? u64(b, co.body + 8 + i * 8) : u32(b, co.body + 8 + i * 4));
  const runs = u32(b, stsc.body + 4);
  let sample = 0;
  for (let r = 0; r < runs; r++) {
    const first = u32(b, stsc.body + 8 + r * 12), per = u32(b, stsc.body + 12 + r * 12);
    const last = r + 1 < runs ? u32(b, stsc.body + 8 + (r + 1) * 12) - 1 : chunks; // chunk numbers start at 1
    for (let c = first; c <= last && sample < n; c++) {
      let off = chunkAt(c - 1);
      for (let k = 0; k < per && sample < n; k++, sample++) {
        const s = size(sample);
        t.offsets.push(off); t.sizes.push(s);
        off += s;
      }
    }
  }
}

/** The samples of the track in one moof (its trafs' truns). `moofAt`: where the moof is in the file. */
function fragment(b: Uint8Array, moofAt: number, t: Track, offsets: number[], sizes: number[]): void {
  const moof = boxes(b)[0]!;
  for (const traf of boxes(b, moof.body, moof.end).filter((x) => x.type === "traf")) {
    const tfhd = child(b, traf, "tfhd");
    if (!tfhd || u32(b, tfhd.body + 4) !== t.id) continue;
    const tf = u32(b, tfhd.body) & 0xffffff;
    let p = tfhd.body + 8, base = moofAt; // without a base offset the data is relative to the moof
    if (tf & 1) { base = u64(b, p); p += 8; }
    if (tf & 2) p += 4;
    if (tf & 8) p += 4;
    const defSize = tf & 0x10 ? u32(b, p) : t.defaultSize;
    let next = -1;
    for (const trun of boxes(b, traf.body, traf.end).filter((x) => x.type === "trun")) {
      const f = u32(b, trun.body) & 0xffffff, n = u32(b, trun.body + 4);
      let q = trun.body + 8;
      if (f & 1) { const d = u32(b, q) | 0; q += 4; next = base + d; } else if (next < 0) next = base;
      if (f & 4) q += 4;
      for (let i = 0; i < n; i++) {
        if (f & 0x100) q += 4;
        const s = f & 0x200 ? u32(b, q) : defSize;
        if (f & 0x200) q += 4;
        if (f & 0x400) q += 4;
        if (f & 0x800) q += 4;
        offsets.push(next); sizes.push(s);
        next += s;
      }
    }
  }
}
