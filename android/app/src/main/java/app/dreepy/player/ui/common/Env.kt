package app.dreepy.player.ui.common

import app.dreepy.player.library.LibraryViews
import app.dreepy.player.ui.library.Listings

/** What the screens of the library are drawn from. */
class Env(val nav: Nav, val act: Actions, val data: LibraryViews) {
    val listings = Listings(nav, act, data)
}
