package app.dreepy.player.ui.sound

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.runtime.getValue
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
