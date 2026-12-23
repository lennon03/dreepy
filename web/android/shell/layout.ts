// Where the phone puts each view of the app. An exhaustive Record: `bun run check` fails when the website adds a View kind that is not
// placed here. (The settings pages have the same in SettingsPages.svelte.)
import type { View } from "../../player/nav.svelte";
import type { IconName } from "../../player/ui/icons";

export type List = "tracks" | "folders" | "tree" | "albums" | "artists" | "albumArtists" | "genres" | "years" | "composers" | "playlists" | "most" | "recent" | "added" | "long";
/** The library's front page, one row each. Liked opens the playlist's page, Queue the player's queue. */
export const LISTS: { id: List | "liked" | "queue"; label: string; icon: IconName }[] = [
  { id: "tracks", label: "All songs", icon: "music" }, { id: "folders", label: "Folders", icon: "folder-search" },
  { id: "tree", label: "Folder hierarchy", icon: "layout-sidebar" }, { id: "albums", label: "Albums", icon: "disc" },
  { id: "artists", label: "Artists", icon: "microphone-2" }, { id: "albumArtists", label: "Album artists", icon: "users" },
  { id: "genres", label: "Genres", icon: "guitar" }, { id: "years", label: "Years", icon: "sparkle" },
  { id: "composers", label: "Composers", icon: "pencil" }, { id: "playlists", label: "Playlists", icon: "playlist" },
  { id: "liked", label: "Liked", icon: "star" }, { id: "queue", label: "Queue", icon: "menu-2" },
  { id: "most", label: "Most played", icon: "chart-line" }, { id: "recent", label: "Recently played", icon: "ear" },
  { id: "added", label: "Recently added", icon: "circle-plus" }, { id: "long", label: "Long", icon: "wave-low" },
];
export const isList = (v: unknown): v is List => v !== "liked" && v !== "queue" && LISTS.some((l) => l.id === v);

/** list: one of the library's lists. page: pushed over the library. player: over Now Playing. */
export const VIEWS: Record<View["kind"], { at: "list"; list: List } | { at: "page" } | { at: "player" }> = {
  tracks: { at: "list", list: "tracks" },
  albums: { at: "list", list: "albums" },
  artists: { at: "list", list: "albumArtists" }, // the web's Artists are album artists
  liked: { at: "page" },
  album: { at: "page" },
  artist: { at: "page" },
  playlist: { at: "page" },
  spatial: { at: "player" },
};
