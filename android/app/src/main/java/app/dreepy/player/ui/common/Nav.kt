package app.dreepy.player.ui.common

import android.content.Context
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.dreepy.player.library.Song
import app.dreepy.player.ui.library.ListId
import app.dreepy.player.ui.sound.SettingsPage

/** A detail page pushed over the library. */
sealed class Page {
    data class Album(val key: String) : Page()
    data class Artist(val name: String) : Page()
    data class Playlist(val id: Long) : Page()
    data object Liked : Page()
    data object Wishlist : Page()
    /** A list the app put together: "obsessions", "most", "artist:<name>" or "shuffle:<seed>". Played or saved from its page. */
    data class Mix(val mix: String) : Page()
}

enum class Kind(val label: String) { TRACKS("Songs"), ALBUMS("Albums"), ARTISTS("Artists"), PLAYLISTS("Playlists") }

@Immutable
data class SortChoice(val by: String, val desc: Boolean)

/** What a menu is about, over its items. */
class MenuHead(val title: String, val sub: String = "", val art: Song? = null, val icon: Ic? = null, val round: Boolean = false)

class MenuItem(
    val label: String,
    val icon: Ic? = null,
    val checked: Boolean = false,
    /** A first tap turns the item into this question; the second runs it. */
    val confirm: String? = null,
    /** Set on the first one alone: it is the menu's heading and does nothing. */
    val head: MenuHead? = null,
    val run: () -> Unit,
)

/** The items of a menu about something. */
fun menuOf(head: MenuHead, items: Menu): Menu = listOf(MenuItem(head.title, head = head) {}) + items

/** Null entries are separators. */
typealias Menu = List<MenuItem?>

data class NameBox(val id: Long?, val value: String = "", val add: List<Long> = emptyList())

data class ConfirmBox(val title: String, val message: String, val label: String, val run: () -> Unit)

/** Something just removed, and the way to put it back. */
class Undo(val message: String, val run: () -> Unit)

/** What the library front page and lists remember across starts. */
interface NavStore {
    fun read(key: String): String?
    fun write(key: String, value: String)

    object None : NavStore {
        override fun read(key: String): String? = null
        override fun write(key: String, value: String) {}
    }

    class Prefs(context: Context) : NavStore {
        private val prefs = context.getSharedPreferences("shell", Context.MODE_PRIVATE)
        override fun read(key: String): String? = prefs.getString(key, null)
        override fun write(key: String, value: String) = prefs.edit().putString(key, value).apply()
    }
}

/**
 * The shell's own state: which list, what lies over the library, and Back (web/android/shell/state.svelte.ts).
 * Compose state, main thread only.
 */
class Nav(private val store: NavStore = NavStore.None) {
    private var listState by mutableStateOf(store.read("list")?.let { n -> ListId.entries.firstOrNull { it.name == n && it.isList } })
    /** The library's list that shows; null: its front page. */
    val list: ListId? get() = listState
    /** The groups opened inside that list (a genre; the folders on the way down). */
    var inside by mutableStateOf(listOf<String>())
        private set

    private var zoomState by mutableStateOf(decodeZoom(store.read("zoom")))
    /** Each list's density. */
    val zoom: Map<String, Int> get() = zoomState
    private var sortState by mutableStateOf(decodeSorts(store.read("sorts")))
    val sorts: Map<String, SortChoice> get() = sortState

    /** The front page is Home rather than the library's. */
    var home by mutableStateOf(false)

    /** Selecting: what is picked, with its songs. */
    var selected by mutableStateOf<Map<String, () -> List<Song>>?>(null)
    var pages by mutableStateOf(listOf<Page>())
        private set
    val page: Page? get() = pages.lastOrNull()

    /** The search over the queue ("Add songs to queue"). */
    var adding by mutableStateOf(false)
    /** Now Playing is open. */
    var now by mutableStateOf(false)
    /** The queue is pulled up over Now Playing. */
    var queue by mutableStateOf(false)
    /** Lyrics in the cover's place. */
    var lyrics by mutableStateOf(false)
    /** A playlist page is editing its songs. */
    var editing by mutableStateOf(false)

    var searchOpen by mutableStateOf(false)
        private set
    /** The search's text and filter, kept for the way back from a result. */
    var query by mutableStateOf("")
    var filter by mutableStateOf<Kind?>(null)

    var settings by mutableStateOf<SettingsPage?>(null)
        private set
    /** Counts openings of the settings, so that each one starts at its page. */
    var settingsTimes by mutableStateOf(0)
        private set

    var menu by mutableStateOf<Menu?>(null)
    /** Songs waiting for a playlist to be picked. */
    var addTo by mutableStateOf<List<Long>?>(null)
    var nameBox by mutableStateOf<NameBox?>(null)
    var confirm by mutableStateOf<ConfirmBox?>(null)
    /** Counts the times something was put in the queue: the queue's tab answers each. */
    var queuedTimes by mutableStateOf(0)
        private set

    fun queued() {
        queuedTimes++
    }

    /** A short line said at the foot (a failure). */
    var message by mutableStateOf<String?>(null)
    /** The last removal, while it can be taken back. */
    var undo by mutableStateOf<Undo?>(null)

    /** The history's depth at a page opened from the search: Back from it returns to the search. */
    private var found = 0
    /** The settings were opened from Now Playing: Back returns there. */
    private var fromNow = false
    private var searchFromNow = false
    /** The queue was opened from elsewhere than Now Playing: Back closes both. */
    private var queueOnly = false

    fun openList(list: ListId?) {
        listState = list
        inside = emptyList()
        selected = null
        store.write("list", list?.name ?: "")
    }

    fun openInside(key: String) {
        inside = inside + key
        selected = null
    }

    fun setZoom(view: String, level: Int) {
        zoomState = zoomState + (view to level)
        store.write("zoom", zoomState.entries.joinToString("\n") { "${it.value} ${it.key}" })
    }

    fun setSort(view: String, by: String, desc: Boolean) {
        sortState = sortState + (view to SortChoice(by, desc))
        store.write("sorts", sortState.entries.joinToString("\n") { "${it.value.by} ${if (it.value.desc) 1 else 0} ${it.key}" })
    }

    fun toggleSelected(key: String, songs: () -> List<Song>) {
        val next = LinkedHashMap(selected ?: emptyMap())
        if (next.remove(key) == null) next[key] = songs
        selected = next
    }

    /** The select button of a list: starts selecting, or stops. */
    fun toggleSelecting() {
        selected = if (selected == null) emptyMap() else null
    }

    fun openSearch() {
        if (now) {
            searchFromNow = true
            closeNow()
        }
        if (searchOpen) return
        selected = null
        query = ""
        filter = null
        found = 0
        searchOpen = true
    }

    private fun asked() {
        selected = null // it belongs to the list that was left
        menu = null
        queue = false
        adding = false
        editing = false
        searchFromNow = false
    }

    /** A page from a row, a result or a menu. */
    fun go(page: Page) {
        asked()
        val fromSearch = searchOpen
        searchOpen = false
        settings = null
        fromNow = false
        now = false
        if (pages.lastOrNull() != page) pages = pages + page
        if (fromSearch) found = pages.size
    }

    fun openSettings(page: SettingsPage) {
        asked()
        if (searchOpen) {
            searchOpen = false
            found = pages.size
        }
        if (now) fromNow = true
        now = false
        settings = page
        settingsTimes++
    }

    fun closeSettings() {
        settings = null
        if (fromNow) {
            fromNow = false
            now = true
        }
    }

    /** The bottom bar's Library: whatever lies over it is shut. */
    fun openLibrary() {
        // tapped on the library itself: back to its front page
        if (settings == null && !searchOpen && !now && !home) openList(null)
        home = false
        selected = null
        adding = false
        menu = null
        confirm = null
        nameBox = null
        addTo = null
        settings = null
        editing = false
        fromNow = false
        searchFromNow = false
        searchOpen = false
        closeNow()
        pages = emptyList()
        found = 0
    }

    /** The bottom bar's Home. */
    fun openHome() {
        openLibrary()
        openList(null)
        home = true
    }

    /** The bottom bar's Queue: opens it from anywhere, and shuts it when it shows. */
    fun openQueue(hasSong: Boolean) {
        if (queue) {
            closeQueue()
            return
        }
        if (!hasSong) return
        queueOnly = !now
        now = true
        queue = true
    }

    fun closeQueue() {
        queue = false
        adding = false
        if (queueOnly) now = false
        queueOnly = false
    }

    fun openNow() {
        queueOnly = false
        now = true
    }

    fun closeNow() {
        queue = false
        queueOnly = false
        adding = false
        now = false
    }

    /** The player emptied its queue. */
    fun noSong() {
        now = false
        queue = false
        adding = false
    }

    /** Pages that no longer exist leave the history (a deleted playlist). */
    fun forget(gone: (Page) -> Boolean) {
        pages = pages.filterNot(gone)
        if (found > pages.size) found = 0
    }

    /** Closes the top-most thing (the back buttons; Android's Back). False: nothing was open. */
    fun back(): Boolean {
        when {
            menu != null || nameBox != null || confirm != null -> {
                menu = null
                nameBox = null
                confirm = null
            }
            addTo != null -> addTo = null
            adding -> adding = false
            selected != null && !now -> selected = null
            queue -> closeQueue()
            now -> now = false
            searchOpen -> {
                selected = null
                searchOpen = false
                if (searchFromNow) {
                    searchFromNow = false
                    now = true
                }
            }
            settings != null -> closeSettings()
            editing -> editing = false
            pages.isNotEmpty() -> {
                selected = null
                val search = found > 0 && found == pages.size
                pages = pages.dropLast(1)
                if (search) {
                    found = 0
                    searchOpen = true
                }
            }
            inside.isNotEmpty() -> inside = inside.dropLast(1)
            list != null -> openList(null)
            else -> return false
        }
        return true
    }

    private companion object {
        fun decodeZoom(s: String?): Map<String, Int> = s.orEmpty().lines().mapNotNull { line ->
            val at = line.indexOf(' ')
            val n = line.take(maxOf(0, at)).toIntOrNull() ?: return@mapNotNull null
            line.substring(at + 1) to n.coerceIn(0, 4)
        }.toMap()

        fun decodeSorts(s: String?): Map<String, SortChoice> = s.orEmpty().lines().mapNotNull { line ->
            val parts = line.split(' ', limit = 3)
            if (parts.size < 3) null else parts[2] to SortChoice(parts[0], parts[1] == "1")
        }.toMap()
    }
}
