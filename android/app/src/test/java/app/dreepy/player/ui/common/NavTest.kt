package app.dreepy.player.ui.common

import app.dreepy.player.ui.library.ListId
import app.dreepy.player.ui.sound.SettingsPage
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Back, as web/android/shell/state.svelte.ts `back()` has it. */
class NavTest {
    private class Memory : NavStore {
        val map = HashMap<String, String>()
        override fun read(key: String) = map[key]
        override fun write(key: String, value: String) { map[key] = value }
    }

    @Test
    fun nothingOpenMeansBackground() = assertFalse(Nav().back())

    @Test
    fun listThenInsideStepsBack() {
        val nav = Nav()
        nav.openList(ListId.GENRES)
        nav.openInside("Jazz")
        assertTrue(nav.back())
        assertEquals(ListId.GENRES, nav.list)
        assertEquals(emptyList<String>(), nav.inside)
        assertTrue(nav.back())
        assertNull(nav.list)
        assertFalse(nav.back())
    }

    @Test
    fun sheetsGoFirst() {
        val nav = Nav()
        nav.openList(ListId.TRACKS)
        nav.addTo = listOf(1L)
        nav.menu = listOf(MenuItem("x") {})
        nav.back()
        assertNull(nav.menu)
        assertEquals(listOf(1L), nav.addTo)
        nav.back()
        assertNull(nav.addTo)
        assertEquals(ListId.TRACKS, nav.list)
    }

    @Test
    fun selectionBeforeTheList() {
        val nav = Nav()
        nav.openList(ListId.TRACKS)
        nav.toggleSelected("1") { emptyList() }
        nav.back()
        assertNull(nav.selected)
        assertEquals(ListId.TRACKS, nav.list)
    }

    @Test
    fun queueOpenedFromTheBarShutsNowPlayingToo() {
        val nav = Nav()
        nav.openQueue(true)
        assertTrue(nav.now && nav.queue)
        nav.back()
        assertFalse(nav.now || nav.queue)
    }

    @Test
    fun queueOpenedInNowPlayingLeavesIt() {
        val nav = Nav()
        nav.openNow()
        nav.queue = true
        nav.adding = true
        nav.back()
        assertTrue(nav.queue && nav.now && !nav.adding)
        nav.back()
        assertTrue(nav.now && !nav.queue)
        nav.back()
        assertFalse(nav.now)
    }

    @Test
    fun queueWithoutASongDoesNothing() {
        val nav = Nav()
        nav.openQueue(false)
        assertFalse(nav.now)
    }

    @Test
    fun aResultsPageReturnsToTheSearch() {
        val nav = Nav()
        nav.openSearch()
        nav.query = "blue"
        nav.go(Page.Album("a"))
        assertFalse(nav.searchOpen)
        nav.go(Page.Artist("b"))
        nav.back() // the album again, not the search yet
        assertEquals(Page.Album("a"), nav.page)
        assertFalse(nav.searchOpen)
        nav.back()
        assertNull(nav.page)
        assertTrue(nav.searchOpen)
        assertEquals("blue", nav.query)
        nav.back()
        assertFalse(nav.searchOpen)
        assertFalse(nav.back())
    }

    @Test
    fun searchAndSettingsFromNowPlayingReturnThere() {
        val nav = Nav()
        nav.openNow()
        nav.openSearch()
        assertFalse(nav.now)
        nav.back()
        assertTrue(nav.now)
        nav.openSettings(SettingsPage.SOUND)
        assertFalse(nav.now)
        nav.back()
        assertTrue(nav.now)
        assertNull(nav.settings)
    }

    @Test
    fun editingAPlaylistThenThePage() {
        val nav = Nav()
        nav.go(Page.Playlist(3))
        nav.editing = true
        nav.back()
        assertFalse(nav.editing)
        assertEquals(Page.Playlist(3), nav.page)
        nav.back()
        assertNull(nav.page)
    }

    @Test
    fun libraryTabShutsEverythingThenGoesToTheFrontPage() {
        val nav = Nav()
        nav.openList(ListId.ALBUMS)
        nav.go(Page.Album("a"))
        nav.openSettings(SettingsPage.SOUND)
        nav.openLibrary()
        assertNull(nav.settings)
        assertNull(nav.page)
        assertEquals(ListId.ALBUMS, nav.list)
        nav.openLibrary()
        assertNull(nav.list)
    }

    @Test
    fun deletedPlaylistLeavesTheHistory() {
        val nav = Nav()
        nav.go(Page.Playlist(1))
        nav.forget { it == Page.Playlist(1) }
        assertNull(nav.page)
    }

    @Test
    fun listZoomAndSortAreKept() {
        val store = Memory()
        Nav(store).apply {
            openList(ListId.YEARS)
            setZoom("tracks", 4)
            setZoom("page:playlist:2", 1)
            setSort("page:playlist:2", "title", true)
        }
        val again = Nav(store)
        assertEquals(ListId.YEARS, again.list)
        assertEquals(4, again.zoom["tracks"])
        assertEquals(1, again.zoom["page:playlist:2"])
        assertEquals(SortChoice("title", true), again.sorts["page:playlist:2"])
    }
}
