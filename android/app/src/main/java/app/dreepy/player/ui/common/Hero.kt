package app.dreepy.player.ui.common

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.layout.LayoutCoordinates
import app.dreepy.player.library.Song

/** A tile that was tapped: what its picture is and where. `holder` names the tile while it is composed. */
class Launch(val art: Song?, val icon: Ic?, val round: Boolean, val from: Rect, val holder: Any)

/** A cover on its way from a tile to a page's header (`forward`), or back. `header`: where it starts from on the way back. */
class Move(val depth: Int, val launch: Launch, val forward: Boolean, val header: Rect?)

/** A tapped cover grows into the header of the page it opens, and goes back into its tile. One picture over everything. */
class Hero {
    private var aimed: Launch? = null
    private var aimedAt = 0L
    private val trips = HashMap<Int, Launch>()
    private var header: LayoutCoordinates? = null
    private var headerDepth = 0
    private var target = 0

    var move by mutableStateOf<Move?>(null)
        private set
    /** Where the header's cover is, once the page that comes has laid it out. */
    var headerRect by mutableStateOf(Rect.Zero)
        private set
    /** 0: at the tile; 1: in the header. */
    val t = Animatable(0f)

    fun aim(launch: Launch) {
        aimed = launch
        aimedAt = System.nanoTime()
    }

    /** A page's header cover was placed. */
    fun placed(depth: Int, at: LayoutCoordinates, tiles: Tiles) {
        if (depth != target) return
        header = at
        headerDepth = depth
        headerRect = tiles.rect(at) ?: return
    }

    /** The pages went from `before` deep to `now`: the cover's journey, if there is one. */
    fun decide(before: Int, now: Int, tiles: Tiles): Move? {
        target = now
        if (now == before + 1) {
            val launch = aimed?.takeIf { System.nanoTime() - aimedAt < 800_000_000 }
            aimed = null
            trips.keys.removeAll { it >= now }
            if (launch == null) return null
            trips[now] = launch
            headerRect = Rect.Zero
            return Move(now, launch, forward = true, header = null)
        }
        aimed = null
        if (now != before - 1) return null
        val launch = trips.remove(before) ?: return null
        // scrolled past its header: the page leaves the plain way
        val at = header?.takeIf { headerDepth == before && it.isAttached } ?: return null
        if (!tiles.showsHalf(at)) return null
        return Move(before, launch, forward = false, header = tiles.rect(at) ?: return null)
    }

    suspend fun run(next: Move, length: Int) {
        t.snapTo(if (next.forward) 0f else 1f)
        move = next
        try {
            t.animateTo(if (next.forward) 1f else 0f, tween(length, easing = EaseOut))
        } finally {
            if (move === next) move = null
        }
    }
}

val LocalHero = staticCompositionLocalOf<Hero?> { null }

/** How deep in the pages this one is; 0: not a page. */
val LocalDepth = compositionLocalOf { 0 }
