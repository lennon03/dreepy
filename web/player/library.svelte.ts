// Derived library views (albums, artists, search index) from app.tracks.
import { app } from "../core";
import type { Playlist, Track } from "../../shared/types";

export interface Album { key: string; title: string; artist: string; year: number | null; tracks: Track[]; artTrack: Track | null; seconds: number }
export interface Artist { name: string; albums: Album[]; trackCount: number; artTrack: Track | null }

const cmpStr = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });
export const trackOrder = (a: Track, b: Track) =>
  (a.discNo ?? 0) - (b.discNo ?? 0) || (a.trackNo ?? 0) - (b.trackNo ?? 0) || cmpStr(a.title, b.title);

/** The star in the player adds songs to the playlist with this name. */
export const LIKED = "Liked Songs";

class Library {
  albums: Album[] = $derived.by(() => {
    const m = new Map<string, Album>();
    for (const t of app.tracks) {
      const artist = t.albumArtist || t.artist || "Unknown artist";
      const title = t.album || "Unknown album";
      const key = `${artist}\u0000${title}`;
      let a = m.get(key);
      if (!a) m.set(key, (a = { key, title, artist, year: t.year, tracks: [], artTrack: null, seconds: 0 }));
      a.tracks.push(t);
      a.seconds += t.durationSec;
      if (!a.artTrack && t.hasArt) a.artTrack = t;
      if (a.year == null) a.year = t.year;
    }
    const list = [...m.values()];
    for (const a of list) a.tracks.sort(trackOrder);
    return list.sort((a, b) => cmpStr(a.artist, b.artist) || (a.year ?? 0) - (b.year ?? 0) || cmpStr(a.title, b.title));
  });
  albumByKey: Map<string, Album> = $derived(new Map(this.albums.map((a) => [a.key, a])));
  artists: Artist[] = $derived.by(() => {
    const m = new Map<string, Artist>();
    for (const a of this.albums) {
      let r = m.get(a.artist);
      if (!r) m.set(a.artist, (r = { name: a.artist, albums: [], trackCount: 0, artTrack: null }));
      r.albums.push(a);
      r.trackCount += a.tracks.length;
      if (!r.artTrack) r.artTrack = a.artTrack;
    }
    return [...m.values()].sort((a, b) => cmpStr(a.name, b.name));
  });
  artistByName: Map<string, Artist> = $derived(new Map(this.artists.map((a) => [a.name, a])));
  sortedTracks: Track[] = $derived.by(() => {
    const order = new Map(this.albums.map((a, i) => [a.key, i]));
    return [...app.tracks].sort((a, b) => {
      const ka = `${a.albumArtist || a.artist || "Unknown artist"}\u0000${a.album || "Unknown album"}`;
      const kb = `${b.albumArtist || b.artist || "Unknown artist"}\u0000${b.album || "Unknown album"}`;
      return (order.get(ka)! - order.get(kb)!) || trackOrder(a, b);
    });
  });
  haystack: string[] = $derived(app.tracks.map((t) => `${t.title}\n${t.artist}\n${t.album}`.toLowerCase()));
  likedPlaylist: Playlist | null = $derived(app.playlists.find((p) => p.name === LIKED) ?? null);
  liked: Set<number> = $derived(new Set(this.likedPlaylist?.trackIds ?? []));
  trackById: Map<number, Track> = $derived(new Map(app.tracks.map((t) => [t.id, t])));
}
export const lib = new Library();

export function albumKeyOf(t: Track) {
  return `${t.albumArtist || t.artist || "Unknown artist"}\u0000${t.album || "Unknown album"}`;
}
