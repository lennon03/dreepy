// What each list of the library holds: its rows, how they can be sorted, and what a row is. Grouping and sorting are
// shared/library.ts and the web's columns; only the choice of what goes where is the phone's.
import { app, player } from "../../core";
import { albumMenu, artistMenu, playlistMenu, trackMenu } from "../../player/actions";
import { albumCols, artistCols, sortRows, type Col } from "../../player/columns";
import { lib, LIKED, type Album, type Artist } from "../../player/library.svelte";
import { fmtTime, nav, plural, type Menu } from "../../player/nav.svelte";
import { folderGroups, folderTree, groupTracks, longSongs, mostPlayed, recentlyAdded, recentlyPlayed, sortByTrack, sortName, sortTracks, TRACK_SORTS, type Group, type TrackSort } from "../../../shared/library";
import type { Playlist, Track } from "../../../shared/types";
import { LISTS, type List } from "./layout";
import { ui } from "./state.svelte";
import { LEVELS, type Cell } from "./zoom";

export interface Listing {
  /** Remembers the density, sort and scroll. */
  view: string;
  title: string;
  items: any[];
  of: (item: any, i: number) => Cell;
  id: (item: any) => string | number;
  /** All its songs, in the order shown. */
  songs: () => Track[];
  sorts: { id: string; label: string }[];
  by: string; desc: boolean;
  name?: (item: any) => string;
  label?: (i: number) => string;
  level: number;
  empty: string;
}

const songsOf = (p: Playlist) => p.trackIds.map((i) => lib.trackById.get(i)).filter((t) => !!t);
const sortOf = (view: string, by: string, desc = false) => ui.sorts[view] ?? { by, desc };

const openMenu = (items: Menu) => (nav.menu = { x: 0, y: 0, items });
export function sortMenu(l: Listing) {
  const set = (by: string, desc: boolean) => (ui.sorts = { ...ui.sorts, [l.view]: { by, desc } });
  openMenu([
    ...l.sorts.map((c) => ({ label: c.label, checked: l.by === c.id, run: () => set(c.id, false) })),
    "sep",
    { label: "Ascending", checked: !l.desc, run: () => set(l.by, false) },
    { label: "Descending", checked: l.desc, run: () => set(l.by, true) },
  ]);
}
export const viewMenu = (l: Listing) => openMenu(LEVELS.map((label, i) => ({ label, checked: (ui.zoom[l.view] ?? l.level) === i, run: () => (ui.zoomAsk = { view: l.view, to: i }) })));

/** A menu with "Select" added: the way into selecting more than one. */
export const selectable = (items: Menu, key: string, tracks: () => Track[]): Menu => [...items, "sep", { label: "Select", icon: "check", run: () => ui.toggleSelected(key, tracks) }];

export function songCell(t: Track, list: Track[], i: number, sub = t.artist): Cell {
  return {
    title: t.title, sub, art: t.hasArt ? t.id : null, current: t.id === player.current?.id, spatial: t.spatial, tracks: () => [t],
    pick: () => player.playTracks(list, i),
    menu: (e) => nav.openMenu(e, selectable(trackMenu(t, { list, index: i }), String(t.id), () => [t])),
  };
}

export function songListing(view: string, title: string, tracks: Track[], by: TrackSort, desc: boolean, empty: string): Listing {
  const s = sortOf(view, by, desc), key = s.by as TrackSort;
  const items = sortTracks(tracks, key, s.desc), name = sortName(key);
  const value = (t: Track) => (key === "year" ? String(t.year ?? "") : key === "length" ? fmtTime(t.durationSec) : key === "plays" ? String(t.plays ?? 0) : "");
  return {
    view, title, items, id: (t: Track) => t.id, songs: () => items, sorts: TRACK_SORTS, by: s.by, desc: s.desc, name: name ?? undefined,
    label: (i) => (items[i] ? value(items[i]!) : ""),
    of: (t: Track, i) => songCell(t, items, i, key === "plays" ? `${plural(t.plays ?? 0, "play")} • ${t.artist}` : key === "length" ? `${fmtTime(t.durationSec)} • ${t.artist}` : t.artist),
    level: 2, empty,
  };
}

/**
 * Songs that come in an order of their own (an album's, a playlist's, a search's relevance), which `own` names: the default, beside
 * the usual sorts. `at`: the row's place in that order. `cell`: what differs from a song's row anywhere.
 */
export function ownListing<T>(view: string, title: string, own: string, all: T[], track: (r: T) => Track, o: { id: (r: T) => string | number; cell?: (r: T, list: Track[], i: number) => Partial<Cell>; empty?: string }): Listing {
  const s = sortOf(view, "own"), key = s.by as TrackSort;
  const items = s.by === "own" ? (s.desc ? [...all].reverse() : all) : sortByTrack(all, track, key, s.desc);
  const list = items.map(track), name = s.by === "own" ? null : sortName(key);
  return {
    view, title, items, id: o.id, songs: () => list, by: s.by, desc: s.desc, level: 2, empty: o.empty ?? "",
    sorts: [{ id: "own", label: own }, ...TRACK_SORTS.filter((x) => x.id !== "folder")],
    name: name ? (r: T) => name(track(r)) : undefined,
    label: (i) => (list[i] && key === "year" ? String(list[i]!.year ?? "") : ""),
    of: (r: T, i) => ({ ...songCell(list[i]!, list, i), ...o.cell?.(r, list, i) }),
  };
}

/** Albums, artists or playlists in an order of their own, beside the sorts of their list. */
function inOwnOrder<T>(view: string, title: string, own: string, all: T[], cols: Col<T>[], o: Parameters<typeof rows<T>>[5]): Listing {
  const at = new Map(all.map((x, i) => [x, i]));
  return rows(view, title, all, [{ id: "own", label: own, width: 0, text: () => "", by: (x) => at.get(x)! }, ...cols], "own", o);
}

/** An artist's albums, as they come on the artist's page or in a search. */
export function artistAlbums(view: string, albums: Album[], own: string): Listing {
  return inOwnOrder(view, "Albums", own, albums, albumCols.filter((c) => c.id !== "artist"), albumRow(2, ""));
}

/** The groups of an unfiltered search, sorted one by one; by relevance until asked. */
export const foundArtists = (artists: Artist[]) => inOwnOrder("search:all:artists", "Artists", "Relevance", artists, artistCols, artistRow(""));
export const foundAlbums = (albums: Album[]) => inOwnOrder("search:all:albums", "Albums", "Relevance", albums, albumCols, albumRow(2, ""));
export const foundPlaylists = (all: Playlist[]) => inOwnOrder("search:all:playlists", "Playlists", "Relevance", all, [
  { id: "name", label: "Name", width: 0, text: (p) => p.name, by: (p) => p.name },
  { id: "tracks", label: "# of Tracks", width: 0, text: (p) => String(p.trackIds.length), by: (p) => p.trackIds.length },
], { id: (p) => p.id, tracks: songsOf, named: ["name"], empty: "", cell: (p) => ({ title: p.name, pick: () => {} }) });

function rows<T>(view: string, title: string, all: T[], cols: Col<T>[], by: string, o: { id: (x: T) => string | number; cell: (x: T) => Cell; tracks: (x: T) => Track[]; named: string[]; level?: number; empty: string }): Listing {
  const s = sortOf(view, by);
  const items = sortRows(all, cols, { col: s.by, desc: s.desc });
  const col = cols.find((c) => c.id === s.by);
  return {
    view, title, items, id: o.id, songs: () => items.flatMap(o.tracks), sorts: cols, by: s.by, desc: s.desc,
    name: col && o.named.includes(col.id) ? (x: T) => col.text(x) : undefined,
    label: (i) => (items[i] && col ? col.text(items[i]!) : ""),
    of: (x: T) => o.cell(x), level: o.level ?? 2, empty: o.empty,
  };
}

const groupCols: Col<Group>[] = [
  { id: "name", label: "Name", width: 0, text: (g) => g.name, by: (g) => g.name },
  { id: "tracks", label: "# of Tracks", width: 0, text: (g) => String(g.tracks.length), by: (g) => g.tracks.length },
];
const groupSorts = (view: string, title: string, groups: Group[], icon: Cell["icon"], empty: string) =>
  rows(view, title, groups, groupCols, "name", {
    id: (g) => g.key, tracks: (g) => g.tracks, named: ["name"], empty,
    cell: (g) => ({
      title: g.name, sub: plural(g.tracks.length, "track"), icon, art: icon ? undefined : (g.tracks.find((t) => t.hasArt)?.id ?? null), round: view === "artists",
      tracks: () => g.tracks, pick: () => ui.openInside(g.key),
      menu: (e) => nav.openMenu(e, selectable(playlistMenu({ id: lib.likedPlaylist?.id ?? -1, name: g.name, trackIds: [] }, g.tracks, { x: 0, y: 0 }), g.key, () => g.tracks)),
    }),
  });

const GROUPS: Partial<Record<List, (tracks: Track[]) => Group[]>> = {
  folders: folderGroups,
  artists: (t) => groupTracks(t, (x) => x.artist),
  genres: (t) => groupTracks(t, (x) => x.genre),
  years: (t) => groupTracks(t, (x) => (x.year ? String(x.year) : null)),
  composers: (t) => groupTracks(t, (x) => x.composer),
};
const ICONS: Partial<Record<List, Cell["icon"]>> = { folders: "folder-search", genres: "guitar", years: "sparkle", composers: "pencil" };
const EMPTY: Partial<Record<List, string>> = {
  genres: "No song says its genre.",
  years: "No song says its year.",
  composers: "No composers yet. They are read from the songs' tags: songs scanned before need a rescan (Library settings).",
  folders: "No folders.",
  most: "Nothing yet. Plays are counted from now on, once half a song (or 4 minutes) has been heard.",
  recent: "Nothing yet. A song appears here once half of it (or 4 minutes) has been heard.",
  long: "No songs of 10 minutes or more.",
};

const albumRow = (level: number, empty: string) => ({
  id: (a: Album) => a.key, tracks: (a: Album) => a.tracks, named: ["title", "artist"], level, empty,
  cell: (a: Album): Cell => ({ title: a.title, sub: a.artist, art: a.artTrack?.id ?? null, tracks: () => a.tracks, pick: () => nav.go({ kind: "album", key: a.key }), menu: (e) => nav.openMenu(e, selectable(albumMenu(a), a.key, () => a.tracks)) }),
});
export function albumListing(view: string, title: string, albums: Album[], level: number, empty = ""): Listing {
  return rows(view, title, albums, albumCols, "artist", albumRow(level, empty));
}

const artistSongs = (a: Artist) => a.albums.flatMap((x) => x.tracks);
const artistRow = (empty: string) => ({
  id: (a: Artist) => a.name, tracks: artistSongs, named: ["name"], empty,
  cell: (a: Artist): Cell => ({ title: a.name, sub: `${plural(a.albums.length, "album")} • ${plural(a.trackCount, "track")}`, art: a.artTrack?.id ?? null, round: true, tracks: () => artistSongs(a), pick: () => nav.go({ kind: "artist", name: a.name }), menu: (e) => nav.openMenu(e, selectable(artistMenu(a), a.name, () => artistSongs(a))) }),
});
export function artistListing(view: string, title: string, artists: Artist[], empty = ""): Listing {
  return rows(view, title, artists, artistCols, "name", artistRow(empty));
}

/** `only`: these, for the search (which cannot make one). */
export function playlistListing(view = "playlists", only?: Playlist[]): Listing {
  const liked = lib.likedPlaylist;
  type P = { p: Playlist | null; name: string; n: number };
  const one = (p: Playlist): P => ({ p, name: p.name, n: p.trackIds.length });
  const all: P[] = only ? only.map(one) : [{ p: liked, name: LIKED, n: lib.liked.size }, ...app.playlists.filter((p) => p.id !== liked?.id).map(one)];
  const cols: Col<P>[] = [
    { id: "made", label: "Date created", width: 0, text: () => "", by: (x) => (x.name === LIKED ? -1 : x.p!.id) },
    { id: "name", label: "Name", width: 0, text: (x) => x.name, by: (x) => x.name },
    { id: "tracks", label: "# of Tracks", width: 0, text: (x) => String(x.n), by: (x) => x.n },
  ];
  const out = rows(view, "Playlists", all, cols, "made", {
    id: (x) => x.p?.id ?? "liked", tracks: (x) => (x.p ? songsOf(x.p) : []), named: ["name"], empty: "",
    cell: (x) => {
      const isLiked = x.name === LIKED, p = x.p;
      return {
        title: x.name, icon: isLiked ? "star" : "playlist",
        sub: isLiked || !p ? plural(x.n, "track") : `${plural(x.n, "track")} • ${fmtTime(songsOf(p).reduce((s, t) => s + t.durationSec, 0))}`,
        tracks: p ? () => songsOf(p) : undefined,
        pick: () => nav.go(isLiked ? { kind: "liked" } : { kind: "playlist", id: p!.id }),
        menu: p ? (e) => nav.openMenu(e, selectable(playlistMenu(p, songsOf(p), { x: 24, y: 200 }), String(p.id), () => songsOf(p))) : undefined,
      };
    },
  });
  if (only) return out;
  const create: P = { p: null, name: "New Playlist", n: -1 };
  return {
    ...out, items: [...out.items, create], id: (x: P) => (x === create ? "new" : out.id(x)),
    name: undefined,
    of: (x: P, i) => (x === create ? { title: "New Playlist", icon: "plus", pick: () => (nav.popover = { x: 24, y: 200, id: null, value: "", add: [] }) } : out.of(x, i)),
  };
}

/** The list that shows: `list`, and the groups opened inside it. */
export function listing(list: List, inside: string[]): Listing {
  const title = LISTS.find((l) => l.id === list)!.label, tracks = app.tracks, empty = EMPTY[list] ?? "No songs.";
  if (list === "tracks") return songListing("tracks", title, lib.sortedTracks, "albumArtist", false, empty);
  if (list === "most") return songListing("most", title, mostPlayed(tracks), "plays", true, empty);
  if (list === "recent") return songListing("recent", title, recentlyPlayed(tracks), "played", true, empty);
  if (list === "added") return songListing("added", title, recentlyAdded(tracks), "added", true, empty);
  if (list === "long") return songListing("long", title, longSongs(tracks), "title", false, empty);
  if (list === "playlists") return playlistListing();
  if (list === "albums") return albumListing("albums", title, lib.albums, 1, empty);
  if (list === "albumArtists") return artistListing("albumArtists", title, lib.artists, empty);
  if (list === "tree") {
    const tree = folderTree(tracks);
    // one folder alone at the top says nothing: start inside it
    let at = inside.at(-1) ?? "";
    if (!inside.length) while (tree.get(at)!.folders.length === 1 && !tree.get(at)!.tracks.length) at = tree.get(at)!.folders[0]!;
    const folder = tree.get(at) ?? tree.get("")!;
    const sort = sortOf("tree", "folder"), key = sort.by as TrackSort;
    const under = (path: string) => sortTracks(tracks.filter((t) => t.dir === path || t.dir?.startsWith(path + "/")), key, sort.desc);
    const songs = sortTracks(folder.tracks, key, sort.desc);
    // folders stay first, by name
    const items: (string | Track)[] = [...(sort.desc ? [...folder.folders].reverse() : folder.folders), ...songs];
    // letters only where one alphabet runs through the list
    const name = folder.folders.length ? null : sortName(key);
    return {
      view: "tree", title: inside.length ? folder.name : title, items, id: (x) => (typeof x === "string" ? x : x.id), sorts: TRACK_SORTS, by: sort.by, desc: sort.desc, level: 2, empty,
      songs: () => under(at), name: name ? (x: Track) => name(x) : undefined,
      of: (x: string | Track) => typeof x === "string"
        ? { title: tree.get(x)!.name, sub: plural(tree.get(x)!.count, "track"), icon: "folder-search", tracks: () => under(x), pick: () => ui.openInside(x), menu: (e) => nav.openMenu(e, selectable(playlistMenu({ id: lib.likedPlaylist?.id ?? -1, name: tree.get(x)!.name, trackIds: [] }, under(x), { x: 0, y: 0 }), x, () => under(x))) }
        : songCell(x, songs, songs.indexOf(x)),
    };
  }
  const groups = GROUPS[list]!(tracks), key = inside.at(-1);
  if (key === undefined) return groupSorts(list, title, groups, ICONS[list], empty);
  const g = groups.find((x) => x.key === key);
  return songListing(`${list}:inside`, g?.name ?? title, g?.tracks ?? [], list === "folders" ? "folder" : list === "artists" ? "album" : "title", false, "No songs.");
}
