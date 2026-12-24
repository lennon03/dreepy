// How a library is grouped and sorted, pure so that any front end can use it.
import type { Track } from "./types";

const coll = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
export const byName = (a: string, b: string) => coll.compare(a, b);

export const LONG_SEC = 600;
export const RECENT = 200;

export type TrackSort = "album" | "title" | "artist" | "albumArtist" | "year" | "added" | "length" | "plays" | "played" | "folder";
export const TRACK_SORTS: { id: TrackSort; label: string }[] = [
  { id: "title", label: "Title" }, { id: "artist", label: "Artist" }, { id: "album", label: "Album" }, { id: "albumArtist", label: "Album artist" },
  { id: "year", label: "Year" }, { id: "added", label: "Date added" }, { id: "length", label: "Length" }, { id: "plays", label: "Play count" },
  { id: "played", label: "Last played" }, { id: "folder", label: "File" },
];

const albumOrder = (a: Track, b: Track) =>
  coll.compare(a.album, b.album) || (a.discNo ?? 0) - (b.discNo ?? 0) || (a.trackNo ?? 0) - (b.trackNo ?? 0) || coll.compare(a.title, b.title);
const CMP: Record<TrackSort, (a: Track, b: Track) => number> = {
  title: (a, b) => coll.compare(a.title, b.title),
  artist: (a, b) => coll.compare(a.artist, b.artist) || albumOrder(a, b),
  album: albumOrder,
  albumArtist: (a, b) => coll.compare(a.albumArtist, b.albumArtist) || (a.year ?? 0) - (b.year ?? 0) || albumOrder(a, b),
  year: (a, b) => (a.year ?? 0) - (b.year ?? 0) || albumOrder(a, b),
  added: (a, b) => a.addedAt - b.addedAt,
  length: (a, b) => a.durationSec - b.durationSec,
  plays: (a, b) => (a.plays ?? 0) - (b.plays ?? 0),
  played: (a, b) => (a.playedAt ?? 0) - (b.playedAt ?? 0),
  folder: (a, b) => coll.compare(a.dir ?? "", b.dir ?? "") || (a.discNo ?? 0) - (b.discNo ?? 0) || (a.trackNo ?? 0) - (b.trackNo ?? 0) || coll.compare(a.title, b.title),
};

/** A new list; equal ones keep the order they came in, in either direction. */
export const sortTracks = (tracks: Track[], by: TrackSort, desc = false): Track[] => sortByTrack(tracks, (t) => t, by, desc);

/** The same for rows that carry a song (a playlist's, with their place in it). */
export function sortByTrack<T>(rows: T[], track: (r: T) => Track, by: TrackSort, desc = false): T[] {
  const c = CMP[by];
  return [...rows].sort(desc ? (a, b) => c(track(b), track(a)) : (a, b) => c(track(a), track(b)));
}

/** The text a name sort goes by (what the alphabet slider runs through); null: the sort is not by a name. */
export function sortName(by: TrackSort): ((t: Track) => string) | null {
  return by === "title" ? (t) => t.title : by === "artist" ? (t) => t.artist : by === "album" ? (t) => t.album : by === "albumArtist" ? (t) => t.albumArtist : null;
}

/** A name's letter on the slider: accents dropped; digits and signs are "#". */
export function letterOf(name: string): string {
  const c = Array.from(name.trim().normalize("NFD"))[0] ?? "";
  return /\p{L}/u.test(c) ? c.toLocaleUpperCase() : "#";
}

/** Where each letter starts in a list sorted by `names`, in the list's own order. */
export function letterIndex(names: string[]): { letter: string; at: number }[] {
  const out: { letter: string; at: number }[] = [], seen = new Set<string>();
  names.forEach((n, at) => {
    const letter = letterOf(n);
    if (!seen.has(letter)) { seen.add(letter); out.push({ letter, at }); }
  });
  return out;
}

export interface Group { key: string; name: string; tracks: Track[] }

/** Songs gathered by what `key` says of them, groups by name; a null key is left out. Songs keep their order. */
export function groupTracks(tracks: Track[], key: (t: Track) => string | null | undefined, name: (key: string) => string = (k) => k): Group[] {
  const m = new Map<string, Group>();
  for (const t of tracks) {
    const k = key(t);
    if (k === null || k === undefined || k === "") continue;
    let g = m.get(k);
    if (!g) m.set(k, (g = { key: k, name: name(k), tracks: [] }));
    g.tracks.push(t);
  }
  return [...m.values()].sort((a, b) => coll.compare(a.name, b.name));
}

const leaf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
/** The folders that hold songs themselves, by their own name. */
export const folderGroups = (tracks: Track[]) => groupTracks(tracks, (t) => t.dir, leaf);

export interface Folder { path: string; name: string; /** Paths of the folders in it. */ folders: string[]; tracks: Track[]; /** Songs in it and below. */ count: number }
/** Every folder that leads to a song, by path; "" is the root. */
export function folderTree(tracks: Track[]): Map<string, Folder> {
  const tree = new Map<string, Folder>();
  const make = (path: string): Folder => {
    let f = tree.get(path);
    if (f) return f;
    tree.set(path, (f = { path, name: leaf(path), folders: [], tracks: [], count: 0 }));
    if (path) make(path.slice(0, Math.max(0, path.lastIndexOf("/")))).folders.push(path);
    return f;
  };
  make("");
  for (const t of tracks) {
    let path = t.dir ?? "";
    make(path).tracks.push(t);
    for (;;) {
      tree.get(path)!.count++;
      if (!path) break;
      path = path.slice(0, Math.max(0, path.lastIndexOf("/")));
    }
  }
  for (const f of tree.values()) f.folders.sort((a, b) => coll.compare(leaf(a), leaf(b)));
  return tree;
}

export const mostPlayed = (tracks: Track[]) => sortTracks(tracks.filter((t) => t.plays), "plays", true).slice(0, RECENT);
export const recentlyPlayed = (tracks: Track[]) => sortTracks(tracks.filter((t) => t.playedAt), "played", true).slice(0, RECENT);
export const recentlyAdded = (tracks: Track[]) => sortTracks(tracks, "added", true).slice(0, RECENT);
export const longSongs = (tracks: Track[]) => tracks.filter((t) => t.durationSec >= LONG_SEC);
