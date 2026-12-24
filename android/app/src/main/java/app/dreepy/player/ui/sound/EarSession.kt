package app.dreepy.player.ui.sound

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.dreepy.core.EarPoint
import app.dreepy.core.EarResult
import app.dreepy.core.applyEarResult
import app.dreepy.player.AppGraph
import app.dreepy.player.playback.Loop
import app.dreepy.player.playback.PlayerState
import org.json.JSONArray
import org.json.JSONObject

/** The sliders moved at this level, not plotted yet. */
data class Touched(val levelDb: Double, val boosts: Map<String, Double>)

data class EarDraft(
    val songId: Long? = null,
    val song: String = "",
    val loop: Loop? = null,
    /** "markers" or "map". */
    val step: String = "map",
    /** The id of the result this draft saves into. */
    val editing: String? = null,
    /** The dots, quietest first: they are what is saved. */
    val plotted: List<EarPoint> = emptyList(),
    val touched: Touched? = null,
    /** Opened with Edit: the page starts it by itself. */
    val resume: Boolean = false,
)

/** The Set by ear draft, kept while the app lives and in preferences, so leaving the page loses nothing. */
object EarSession {
    private var draftState by mutableStateOf<EarDraft?>(null)
    private var activeState by mutableStateOf<String?>(null)
    private var prefs: android.content.SharedPreferences? = null

    var draft: EarDraft?
        get() = draftState
        set(v) {
            draftState = v
            prefs?.edit()?.putString("draft", v?.let(::write))?.apply()
        }

    /** The result being looked at. */
    var activeId: String?
        get() = activeState
        set(v) {
            activeState = v
            prefs?.edit()?.putString("active", v)?.apply()
        }

    /** The last result that was put in use, for its Undo. */
    var used by mutableStateOf<Pair<String, GroupChange>?>(null)

    fun attach(context: Context) {
        if (prefs != null) return
        val p = context.applicationContext.getSharedPreferences("ear", Context.MODE_PRIVATE)
        prefs = p
        draftState = p.getString("draft", null)?.let(::read)
        activeState = p.getString("active", null)
    }

    private fun write(d: EarDraft): String = JSONObject()
        .put("songId", d.songId ?: JSONObject.NULL)
        .put("song", d.song)
        .put("step", d.step)
        .put("editing", d.editing ?: JSONObject.NULL)
        .put("loop", d.loop?.let { JSONArray().put(it.startSec).put(it.endSec) } ?: JSONObject.NULL)
        .put("plotted", JSONArray(d.plotted.map { p ->
            JSONObject().put("level", p.levelDb).put("name", p.name).put("marker", p.marker ?: JSONObject.NULL).put("boosts", JSONObject(p.boosts))
        }))
        .toString()

    private fun read(text: String): EarDraft? = try {
        val o = JSONObject(text)
        val list = o.getJSONArray("plotted")
        EarDraft(
            songId = if (o.isNull("songId")) null else o.getLong("songId"),
            song = o.optString("song"),
            loop = o.optJSONArray("loop")?.let { Loop(it.getDouble(0), it.getDouble(1)) },
            step = o.optString("step", "map"),
            editing = if (o.isNull("editing")) null else o.getString("editing"),
            plotted = (0 until list.length()).map { i ->
                val p = list.getJSONObject(i)
                val b = p.getJSONObject("boosts")
                EarPoint(p.getDouble("level"), if (p.isNull("marker")) null else p.getString("marker"), p.getString("name"), b.keys().asSequence().associateWith { b.getDouble(it) })
            }.sortedBy { it.levelDb },
        )
    } catch (_: org.json.JSONException) {
        null
    }
}

const val MAX_RESULTS = 30

fun songLabel(state: PlayerState): String = state.current?.let { "${it.artist} - ${it.title}" }.orEmpty()

/** Opens a saved result to change it. The volume does not move. */
fun loadResult(graph: AppGraph, r: EarResult) {
    val state = graph.player.state.value
    EarSession.draft = EarDraft(state.current?.id, songLabel(state), editing = r.id, plotted = r.points, resume = true)
    EarSession.activeId = r.id
}

/** Puts a result in this profile's groups: from then on it is what you hear. */
fun useResult(graph: AppGraph, r: EarResult) {
    graph.sound.boostOverride.value = null
    val change = graph.sound.changeGroups { applyEarResult(it, r, Preview.fitKind, newProfileId()) }
    EarSession.used = r.id to change
    Preview.earId = r.id
}

/** Saves a result, the newest first (at most 30). */
fun saveResult(graph: AppGraph, r: EarResult) {
    graph.sound.update { s -> s.copy(earResults = (listOf(r) + s.earResults.filter { it.id != r.id }).take(MAX_RESULTS)) }
    EarSession.activeId = r.id
}
