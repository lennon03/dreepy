// The tags of a parsed music file (music-metadata), as the library keeps them. Used by the server scan and the web version's.
import type { IAudioMetadata } from "music-metadata";

export const AUDIO_EXTENSIONS = new Set(["flac", "mp3", "m4a", "aac", "ogg", "opus", "wav", "webm"]);
/** Pictures in a song's folder that count as its cover, best first (name without extension, then extension). */
export const COVER_NAMES = ["cover", "folder", "front", "album", "albumart"];
export const COVER_EXTS = ["jpg", "jpeg", "png", "webp"];

export interface Tags {
  title: string; artist: string; albumArtist: string; album: string;
  trackNo: number | null; discNo: number | null; year: number | null; genre: string | null;
  durationSec: number; trackGainDb: number | null; albumGainDb: number | null; trackPeak: number | null; hasPicture: boolean;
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

/** The track gain tag of a parsed file, against the -18 LUFS reference. */
export function gainTag(md: IAudioMetadata): number | null {
  return fin(md.common.replayGainTrackGain?.dB) ?? matroska(md, "REPLAYGAIN_GAIN") ?? r128(md.native as never, "R128_TRACK_GAIN");
}

/** `fileTitle`: the file name without extension, used when the song has no title. */
export function tagsOf(md: IAudioMetadata, fileTitle: string): Tags {
  const c = md.common;
  const artist = c.artist || c.albumArtist || "Unknown Artist";
  return {
    title: c.title || fileTitle, artist, albumArtist: c.albumArtist || artist, album: c.album || "Unknown Album",
    trackNo: int(c.trackNumber), discNo: int(c.discNumber), year: int(c.year), genre: c.genres?.[0] ?? null,
    durationSec: fin(md.format.duration) ?? 0,
    trackGainDb: gainTag(md),
    albumGainDb: fin(c.replayGainAlbumGain?.dB) ?? r128(md.native as never, "R128_ALBUM_GAIN"),
    trackPeak: fin(c.replayGainTrackPeak?.ratio) ?? matroska(md, "REPLAYGAIN_PEAK"),
    hasPicture: (c.picture?.length ?? 0) > 0,
  };
}
