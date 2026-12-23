// What the app's native tag reader found (media/Tags.java), put in the shape the web reader gives, so that the one tagsOf()
// decides titles, gains and Atmos for both.
import type { IAudioMetadata } from "music-metadata";

export interface NativeTags {
  duration: number; channels: number; picture: boolean; codec: string;
  title?: string; artist?: string; albumartist?: string; album?: string; track?: string; disc?: string; date?: string; genre?: string; composer?: string;
  /** ReplayGain and R128, [NAME, value]. */
  tags: [string, string][];
}

export function toMetadata(n: NativeTags): IAudioMetadata {
  const num = (s: string | undefined) => (s === undefined ? undefined : parseInt(s, 10) || undefined);
  const tag = (name: string) => { const v = n.tags.find((t) => t[0] === name)?.[1]; const x = v === undefined ? NaN : parseFloat(v); return Number.isFinite(x) ? x : undefined; };
  const track = tag("REPLAYGAIN_TRACK_GAIN"), album = tag("REPLAYGAIN_ALBUM_GAIN"), peak = tag("REPLAYGAIN_TRACK_PEAK");
  return {
    common: {
      title: n.title, artist: n.artist, albumArtist: n.albumartist, album: n.album, trackNumber: num(n.track), discNumber: num(n.disc),
      year: num(n.date), genres: n.genre ? [n.genre] : undefined, composers: n.composer ? [n.composer] : undefined, picture: n.picture ? [{}] : undefined,
      replayGainTrackGain: track === undefined ? undefined : { dB: track }, replayGainAlbumGain: album === undefined ? undefined : { dB: album },
      replayGainTrackPeak: peak === undefined ? undefined : { ratio: peak },
    },
    native: { n: n.tags.map(([id, value]) => ({ id, value })) },
    format: { duration: n.duration, numberOfChannels: n.channels || undefined, codec: n.codec },
    quality: { warnings: [] },
  } as unknown as IAudioMetadata;
}
