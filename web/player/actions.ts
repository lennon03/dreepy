// What the menus and buttons do. Starts playback only when the user picks a Play or Shuffle action.
import { api, app, player } from "../core";
import type { Playlist, Track } from "../../shared/types";
import { albumKeyOf, lib, LIKED, type Album, type Artist } from "./library.svelte";
import { nav, type Menu } from "./nav.svelte";
import { theatre } from "./theatre/state.svelte";

export function report(e: unknown) { app.error = (e as Error)?.message ?? String(e); }

export function shuffle(tracks: Track[]) {
  if (!tracks.length) return;
  player.shuffle = true;
  player.playTracks(tracks, Math.floor(Math.random() * tracks.length));
}

// ---------- Playlists ----------
export async function createPlaylist(name: string, add: number[]) {
  try {
    const p = await api.createPlaylist(name);
    if (add.length) await api.updatePlaylist(p.id, { trackIds: add });
    else nav.go({ kind: "playlist", id: p.id });
  } catch (e) { report(e); }
}
export async function renamePlaylist(id: number, name: string) {
  try { await api.updatePlaylist(id, { name }); } catch (e) { report(e); }
}
export async function deletePlaylist(id: number) {
  try {
    await api.deletePlaylist(id);
    nav.forget((v) => v.kind === "playlist" && v.id === id);
  } catch (e) { report(e); }
}
export async function addToPlaylist(id: number, ids: number[]) {
  const p = app.playlists.find((x) => x.id === id);
  if (p) await setPlaylistTracks(id, [...p.trackIds, ...ids]);
}
export async function setPlaylistTracks(id: number, ids: number[]) {
  try { await api.updatePlaylist(id, { trackIds: ids }); } catch (e) { report(e); }
}

/** Moves the song at `from` to `to`, both positions in the playlist. */
export function moveInPlaylist(p: Playlist, from: number, to: number) {
  if (from === to) return;
  const ids = [...p.trackIds];
  const [x] = ids.splice(from, 1);
  ids.splice(to, 0, x!);
  void setPlaylistTracks(p.id, ids);
}
export const removeFromPlaylist = (p: Playlist, at: number) => void setPlaylistTracks(p.id, p.trackIds.filter((_, i) => i !== at));

// ---------- Liked Songs: a normal playlist with that name, made on the first star ----------
let likes: Promise<void> = Promise.resolve();
/** Likes all the tracks, or unlikes them when every one is liked already. Calls run one after the other. */
export function toggleLike(ids: number[]) {
  likes = likes.then(async () => {
    try {
      const p = lib.likedPlaylist ?? (await api.createPlaylist(LIKED));
      const have = new Set(p.trackIds);
      const next = ids.every((i) => have.has(i))
        ? p.trackIds.filter((i) => !ids.includes(i))
        : [...p.trackIds, ...ids.filter((i) => !have.has(i))];
      await api.updatePlaylist(p.id, { trackIds: next });
    } catch (e) { report(e); }
  });
}
export const allLiked = (ids: number[]) => ids.length > 0 && ids.every((i) => lib.liked.has(i));

// ---------- Menus ----------
const idsOf = (t: Track[]) => t.map((x) => x.id);
const playItems = (tracks: Track[]): Menu => [
  { label: "Play", icon: "player-play", run: () => player.playTracks(tracks) },
  { label: "Play next", run: () => player.playNext(tracks) },
];
const addItem = (tracks: Track[]) => ({ label: "Add to playlist", icon: "playlist-add" as const, run: () => { nav.addTo = idsOf(tracks); } });
const queueItem = (tracks: Track[]) => ({ label: "Add to queue", icon: "plus" as const, run: () => player.addToQueue(tracks) });
const shuffleItem = (tracks: Track[]) => ({ label: "Shuffle", icon: "arrows-shuffle" as const, run: () => shuffle(tracks) });
export function addToAb(tracks: Track[]) {
  const ids = app.settings.abIds;
  for (const t of tracks) if (!ids.includes(t.id) && ids.length < 12) ids.push(t.id);
}
const abItem = (tracks: Track[]) => ({ label: "Compare while tuning", icon: "plus" as const, run: () => addToAb(tracks) });
const likeItem = (tracks: Track[]) => {
  const on = allLiked(idsOf(tracks));
  return { label: on ? "Unlike" : "Like", icon: on ? ("star-filled" as const) : ("star" as const), run: () => toggleLike(idsOf(tracks)) };
};
export function goArtist(t: Track) {
  nav.go({ kind: "artist", name: lib.artistByName.has(t.artist) ? t.artist : (lib.albumByKey.get(albumKeyOf(t))?.artist ?? t.artist) });
}
const goItems = (t: Track): Menu => [
  { label: "Go to artist", icon: "users", run: () => goArtist(t) },
  { label: "Go to album", icon: "disc", run: () => nav.go({ kind: "album", key: albumKeyOf(t) }) },
];

export function trackMenu(t: Track, opts: { list?: Track[]; index?: number; playlist?: Playlist; at?: number } = {}): Menu {
  const m: Menu = [...playItems([t])];
  const { list, index, playlist, at } = opts;
  if (list && index !== undefined) m.push({ label: "Play from here", run: () => player.playTracks(list, index) });
  m.push(queueItem([t]), abItem([t]), "sep", ...goItems(t), "sep", likeItem([t]), addItem([t]));
  if (playlist && at !== undefined) {
    m.push("sep", { label: "Remove from playlist", icon: "playlist-x", run: () => removeFromPlaylist(playlist, at) });
  }
  return m;
}
export const albumMenu = (a: Album, withArtist = true): Menu => [
  ...playItems(a.tracks), shuffleItem(a.tracks), queueItem(a.tracks), "sep",
  ...(withArtist ? [{ label: "Go to artist", icon: "users" as const, run: () => nav.go({ kind: "artist" as const, name: a.artist }) }, "sep" as const] : []),
  addItem(a.tracks),
];
export function artistMenu(a: Artist): Menu {
  const t = a.albums.flatMap((x) => x.tracks);
  return [...playItems(t), shuffleItem(t), queueItem(t), "sep", addItem(t)];
}
export function playlistMenu(p: Playlist, tracks: Track[], at: { x: number; y: number }): Menu {
  const m: Menu = [...playItems(tracks), shuffleItem(tracks), queueItem(tracks)];
  if (p.id !== lib.likedPlaylist?.id) {
    m.push("sep",
      { label: "Rename", icon: "pencil", run: () => { nav.popover = { ...at, id: p.id, value: p.name, add: [] }; } },
      { label: "Delete playlist", icon: "x", confirm: "Click again to delete", run: () => void deletePlaylist(p.id) });
  }
  return m;
}
export const queueMenu = (t: Track, i: number): Menu => [
  ...goItems(t).reverse(), "sep", addItem([t]), likeItem([t]), "sep",
  { label: "Remove", icon: "x", run: () => player.removeAt(i) },
];
/** Right click on the song in the player bar and in theatre mode (Hummingbird's info_section.rs; a browser cannot show a file's folder). */
export const infoMenu = (t: Track | null): Menu => [
  ...(t ? [...goItems(t), "sep" as const, likeItem([t]), addItem([t]), "sep" as const] : []),
  { label: "Theatre mode", checked: theatre.open, run: () => theatre.toggle() },
];
export const repeatMenu = (): Menu => ([["off", "Off"], ["all", "Repeat"], ["one", "Repeat One"]] as const)
  .map(([id, label]) => ({ label, checked: player.repeat === id, run: () => (player.repeat = id) }));
export function cycleRepeat() { player.repeat = player.repeat === "off" ? "all" : player.repeat === "all" ? "one" : "off"; }
