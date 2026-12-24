package app.dreepy.player.ui.sound

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import app.dreepy.player.ui.common.Anim
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

/**
 * The look of the player, set on the Sound page and read by the main screens (web/android/shell/SoundRows.svelte), and
 * whether lyrics may be looked up online. Compose state: reading it recomposes on change.
 */
class UiPrefs private constructor(private val prefs: SharedPreferences) {
    private var backdropState by mutableStateOf(prefs.getBoolean("backdrop", true))
    private var barsState by mutableStateOf(prefs.getString("seek", "bars") != "line")
    private var solidState by mutableStateOf(prefs.getBoolean("solid", false))
    private var fastState by mutableStateOf(prefs.getBoolean("fast", false))
    private var lyricsState by mutableStateOf(prefs.getBoolean("lyricsWeb", false))

    /** Album art in the background. */
    var backdrop: Boolean
        get() = backdropState
        set(v) { backdropState = v; prefs.edit().putBoolean("backdrop", v).apply() }
    /** The seek bar shows loudness bars; false = a thin line. */
    var seekBars: Boolean
        get() = barsState
        set(v) { barsState = v; prefs.edit().putString("seek", if (v) "bars" else "line").apply() }
    /** Reduce glass effects. */
    var solid: Boolean
        get() = solidState
        set(v) { solidState = v; prefs.edit().putBoolean("solid", v).apply() }
    var fastAnimations: Boolean
        get() = fastState
        set(v) { fastState = v; prefs.edit().putBoolean("fast", v).apply() }
    // the Animations page
    private var flightState by mutableStateOf(prefs.getBoolean("anim.flight", true))
    private var intoTileState by mutableStateOf(prefs.getBoolean("anim.intoTile", true))
    private var miniSlideState by mutableStateOf(prefs.getBoolean("anim.miniSlide", true))
    private var zoomState by mutableStateOf(prefs.getBoolean("anim.zoom", true))
    private var tintState by mutableStateOf(prefs.getBoolean("tint", false))

    private val anims = mutableStateMapOf<Anim, Boolean>().also { m -> Anim.entries.forEach { m[it] = prefs.getBoolean("anim.${it.key}", it.default) } }

    fun on(a: Anim): Boolean = anims[a] == true

    fun set(a: Anim, v: Boolean) {
        anims[a] = v
        prefs.edit().putBoolean("anim.${a.key}", v).apply()
    }

    var animFlight: Boolean
        get() = flightState
        set(v) { flightState = v; prefs.edit().putBoolean("anim.flight", v).apply() }
    var animIntoTile: Boolean
        get() = intoTileState
        set(v) { intoTileState = v; prefs.edit().putBoolean("anim.intoTile", v).apply() }
    var animMiniSlide: Boolean
        get() = miniSlideState
        set(v) { miniSlideState = v; prefs.edit().putBoolean("anim.miniSlide", v).apply() }
    var animZoom: Boolean
        get() = zoomState
        set(v) { zoomState = v; prefs.edit().putBoolean("anim.zoom", v).apply() }
    /** The black behind the library takes the playing album's colour. */
    var tint: Boolean
        get() = tintState
        set(v) { tintState = v; prefs.edit().putBoolean("tint", v).apply() }

    /** Look up missing lyrics on lrclib.net; off until asked for. */
    var lyricsWeb: Boolean
        get() = lyricsState
        set(v) { lyricsState = v; prefs.edit().putBoolean("lyricsWeb", v).apply() }

    companion object {
        @Volatile private var one: UiPrefs? = null
        fun of(context: Context): UiPrefs = one ?: synchronized(this) {
            one ?: UiPrefs(context.applicationContext.getSharedPreferences("ui", Context.MODE_PRIVATE)).also { one = it }
        }
    }
}
