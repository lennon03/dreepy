package app.dreepy.player.ui.library

import app.dreepy.player.ui.common.Ic

/** The library's front page, one row each. Liked opens the playlist's page, Queue the player's queue. */
enum class ListId(val label: String, val icon: Ic, val isList: Boolean = true) {
    TRACKS("All songs", Ic.Music),
    FOLDERS("Folders", Ic.FolderSearch),
    TREE("Folder hierarchy", Ic.LayoutSidebar),
    ALBUMS("Albums", Ic.Disc),
    ARTISTS("Artists", Ic.Microphone2),
    ALBUM_ARTISTS("Album artists", Ic.Users),
    GENRES("Genres", Ic.Guitar),
    YEARS("Years", Ic.Sparkle),
    COMPOSERS("Composers", Ic.Pencil),
    PLAYLISTS("Playlists", Ic.Playlist),
    LIKED("Liked", Ic.Star, false),
    QUEUE("Queue", Ic.Menu2, false),
    MOST("Most played", Ic.ChartLine),
    RECENT("Recently played", Ic.Ear),
    ADDED("Recently added", Ic.CirclePlus),
    LONG("Long", Ic.WaveLow),
}
