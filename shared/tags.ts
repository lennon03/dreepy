// The tags of a parsed music file (music-metadata), as the library keeps them. Used by the server scan and the web version's.
import type { IAudioMetadata } from "music-metadata";

export const AUDIO_EXTENSIONS = new Set(["flac", "mp3", "m4a", "aac", "ogg", "opus", "wav", "webm", "ec3", "eac3"]);
/** Raw E-AC-3 streams: no container and no tags (music-metadata cannot read them, see eac3Metadata). */
export const RAW_EAC3_EXTENSIONS = new Set(["ec3", "eac3"]);
/** Pictures in a song's folder that count as its cover, best first (name without extension, then extension). */
export const COVER_NAMES = ["cover", "folder", "front", "album", "albumart"];
export const COVER_EXTS = ["jpg", "jpeg", "png", "webp"];

export interface Tags {
  title: string; artist: string; albumArtist: string; album: string;
  trackNo: number | null; discNo: number | null; year: number | null; genre: string | null; composer: string | null;
  durationSec: number; spatial: boolean; trackGainDb: number | null; albumGainDb: number | null; trackPeak: number | null; hasPicture: boolean; channels?: number;
}

const fin = (x: number | null | undefined): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);
const int = (x: number | null | undefined): number | null => (typeof x === "number" && Number.isFinite(x) && x > 0 ? Math.floor(x) : null);

function r128(native: Record<string, { id: string; value: unknown }[]> | undefined, id: string): number | null {
  if (!native) return null;
  for (const tags of Object.values(native)) for (const t of tags) {
    if (t.id.toUpperCase() === id) {
      const n = Number(typeof t.value === "string" ? t.value.trim() : t.value);
      if (Number.isFinite(n)) return n / 256 + 5; // Q7.8 relative to -23 LUFS, moved to the -18 reference
    }
  }
  return null;
}

/** In WebM, taggers write REPLAYGAIN_GAIN and _PEAK on the track, which the parser does not map. */
function matroska(md: IAudioMetadata, name: string): number | null {
  const tag = md.native.matroska?.find((t) => t.id.toUpperCase() === `TRACK:${name}`);
  return tag ? fin(parseFloat(String(tag.value))) : null;
}

/**
 * What a ReplayGain tag's gain lacks to the -18 LUFS reference, from the reference the file declares in LUFS (some taggers
 * aim at -23). A reference in dB is the old 89 dB SPL one, which stands for -18, and a file that declares none is taken so.
 */
function toReference(md: IAudioMetadata): number {
  for (const tags of Object.values(md.native)) for (const t of tags) {
    if (!t.id.toUpperCase().endsWith("REPLAYGAIN_REFERENCE_LOUDNESS")) continue;
    const lufs = /^\s*(-\d+(?:\.\d*)?)\s*LUFS\s*$/i.exec(String(t.value))?.[1];
    if (lufs) return -18 - Number(lufs);
  }
  return 0;
}
const moved = (md: IAudioMetadata, gain: number | null): number | null => (gain === null ? null : Math.round((gain + toReference(md)) * 100) / 100);

/** The track gain tag of a parsed file, against the -18 LUFS reference. */
export function gainTag(md: IAudioMetadata): number | null {
  return moved(md, fin(md.common.replayGainTrackGain?.dB) ?? matroska(md, "REPLAYGAIN_GAIN")) ?? r128(md.native as never, "R128_TRACK_GAIN");
}

/** `fileTitle`: the file name without extension, used when the song has no title. `ext`: the file's extension, lower case. */
export function tagsOf(md: IAudioMetadata, fileTitle: string, ext = ""): Tags {
  const c = md.common;
  const artist = c.artist || c.albumArtist || "Unknown Artist";
  return {
    title: c.title || fileTitle, artist, albumArtist: c.albumArtist || artist, album: c.album || "Unknown Album",
    trackNo: int(c.trackNumber), discNo: int(c.discNumber), year: int(c.year), genre: c.genres?.[0] ?? null, composer: c.composers?.[0] ?? null,
    durationSec: fin(md.format.duration) ?? 0,
    channels: fin(md.format.numberOfChannels) ?? undefined,
    spatial: md.format.codec === "E-AC-3" || RAW_EAC3_EXTENSIONS.has(ext), // decoded by OpenJOC
    trackGainDb: gainTag(md),
    albumGainDb: moved(md, fin(c.replayGainAlbumGain?.dB)) ?? r128(md.native as never, "R128_ALBUM_GAIN"),
    trackPeak: fin(c.replayGainTrackPeak?.ratio) ?? matroska(md, "REPLAYGAIN_PEAK"),
    hasPicture: (c.picture?.length ?? 0) > 0,
  };
}

const EAC3_RATES = [48000, 44100, 32000], EAC3_RATES_HALF = [24000, 22050, 16000], EAC3_BLOCKS = [1, 2, 3, 6];

/**
 * The little a raw E-AC-3 stream says about itself, shaped like music-metadata's result (which cannot read it): the
 * duration, from its frame headers. Throws when the bytes do not start with E-AC-3 frames.
 */
export function eac3Metadata(b: Uint8Array): IAudioMetadata {
  let at = 0, samples = 0, rate = 0;
  while (at + 5 <= b.length && b[at] === 0x0b && b[at + 1] === 0x77) {
    const strmtyp = b[at + 2]! >> 6, substream = (b[at + 2]! >> 3) & 7, size = (((b[at + 2]! & 7) << 8) | b[at + 3]!) * 2 + 2;
    const fscod = b[at + 4]! >> 6, code = (b[at + 4]! >> 4) & 3;
    if (!rate) rate = (fscod === 3 ? EAC3_RATES_HALF[code] : EAC3_RATES[fscod]) ?? 0;
    if (strmtyp !== 1 && substream === 0) samples += (fscod === 3 ? 6 : EAC3_BLOCKS[code]!) * 256; // a dependent substream is part of its frame
    at += size;
  }
  if (!samples || !rate) throw new Error("not an E-AC-3 stream");
  return { common: {}, native: {}, quality: { warnings: [] }, format: { container: "E-AC-3", codec: "E-AC-3", sampleRate: rate, duration: samples / rate } } as unknown as IAudioMetadata;
}
