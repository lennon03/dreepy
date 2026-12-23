// Where the phone puts each view of the app. An exhaustive Record: `bun run check` fails when the website adds a View kind that is not
// placed here. (The settings pages have the same in SettingsPages.svelte.)
import type { View } from "../../player/nav.svelte";

export type Tab = "tracks" | "albums" | "artists" | "playlists";
export const TABS: { id: Tab; label: string }[] = [
  { id: "tracks", label: "Tracks" }, { id: "albums", label: "Albums" }, { id: "artists", label: "Artists" }, { id: "playlists", label: "Playlists" },
];

/** tab: one of the library's lists. page: pushed over the library. player: over Now Playing. */
export const VIEWS: Record<View["kind"], { at: "tab"; tab: Tab } | { at: "page" } | { at: "player" }> = {
  tracks: { at: "tab", tab: "tracks" },
  albums: { at: "tab", tab: "albums" },
  artists: { at: "tab", tab: "artists" },
  liked: { at: "page" },
  album: { at: "page" },
  artist: { at: "page" },
  playlist: { at: "page" },
  spatial: { at: "player" },
};
