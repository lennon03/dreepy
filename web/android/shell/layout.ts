// Where the phone puts each view of the app. An exhaustive Record: `bun run check` fails when the website adds a View kind that is not
// placed here. (The settings pages have the same in SettingsPages.svelte.)
import type { View } from "../../player/nav.svelte";
import type { IconName } from "../../player/ui/icons";

export type List = "playlists" | "artists" | "albums" | "tracks";
/** The library's front page, one row each. */
export const LISTS: { id: List; label: string; icon: IconName }[] = [
  { id: "playlists", label: "Playlists", icon: "playlist" }, { id: "artists", label: "Artists", icon: "microphone-2" },
  { id: "albums", label: "Albums", icon: "disc" }, { id: "tracks", label: "Songs", icon: "music" },
];

/** list: one of the library's lists. page: pushed over the library. player: over Now Playing. */
export const VIEWS: Record<View["kind"], { at: "list"; list: List } | { at: "page" } | { at: "player" }> = {
  tracks: { at: "list", list: "tracks" },
  albums: { at: "list", list: "albums" },
  artists: { at: "list", list: "artists" },
  liked: { at: "page" },
  album: { at: "page" },
  artist: { at: "page" },
  playlist: { at: "page" },
  spatial: { at: "player" },
};
