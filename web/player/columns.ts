// The columns of the three list pages and how they sort, shared with the phone's lists (web/android/shell), whose sort menu is made from them.
import type { Track } from "../../shared/types";
import type { Album, Artist } from "./library.svelte";
import { fmtTime, type Sort } from "./nav.svelte";

export interface Col<T> { id: string; label: string; width: number; /** Its width on a phone, where columns without one are left out. */ phone?: number; text: (r: T) => string; by: (r: T) => string | number }

export const albumCols: Col<Album>[] = [
  { id: "title", label: "Title", width: 300, phone: 190, text: (a) => a.title, by: (a) => a.title },
  { id: "artist", label: "Artist", width: 200, phone: 110, text: (a) => a.artist, by: (a) => a.artist },
  { id: "date", label: "Date", width: 125, text: (a) => (a.year ? String(a.year) : ""), by: (a) => a.year ?? 0 },
  { id: "count", label: "Tracks", width: 100, text: (a) => String(a.tracks.length), by: (a) => a.tracks.length },
  { id: "length", label: "Length", width: 100, text: (a) => fmtTime(a.seconds), by: (a) => a.seconds },
];
export const artistCols: Col<Artist>[] = [
  { id: "name", label: "Name", width: 400, phone: 240, text: (a) => a.name, by: (a) => a.name },
  { id: "albums", label: "# of Albums", width: 150, text: (a) => String(a.albums.length), by: (a) => a.albums.length },
  { id: "tracks", label: "# of Tracks", width: 150, phone: 100, text: (a) => String(a.trackCount), by: (a) => a.trackCount },
];
export const trackCols: Col<Track>[] = [
  { id: "no", label: "#", width: 75, text: (t) => (t.trackNo ? String(t.trackNo) : ""), by: (t) => (t.discNo ?? 1) * 1000 + (t.trackNo ?? 0) },
  { id: "title", label: "Title", width: 350, phone: 190, text: (t) => t.title + (t.spatial ? "  (Spatial)" : "") + (t.capped ? "  (capped)" : ""), by: (t) => t.title },
  { id: "album", label: "Album", width: 250, text: (t) => t.album, by: (t) => t.album },
  { id: "artist", label: "Artist", width: 225, phone: 110, text: (t) => t.artist, by: (t) => t.artist },
  { id: "length", label: "Length", width: 100, text: (t) => fmtTime(t.durationSec), by: (t) => t.durationSec },
];

const coll = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
/** The rows in the chosen column's order; equal ones keep the order they came in. */
export function sortRows<T>(rows: T[], cols: Col<T>[], s: Sort): T[] {
  const c = cols.find((x) => x.id === s.col);
  if (!c) return rows;
  const d = s.desc ? -1 : 1;
  return rows.map((r) => [c.by(r), r] as const)
    .sort(([a], [b]) => d * (typeof a === "number" && typeof b === "number" ? a - b : coll.compare(String(a), String(b))))
    .map(([, r]) => r);
}
