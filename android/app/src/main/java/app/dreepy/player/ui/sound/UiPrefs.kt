package app.dreepy.player.ui.sound

import app.dreepy.player.ui.theme.SongSize
import android.content.Context
import android.content.SharedPreferences
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import app.dreepy.player.ui.common.Anim
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

enum class ThemeMode(val label: String) { DARK("Dark"), LIGHT("Light"), SYSTEM("As the phone") }

/** The three grounds of Now Playing: the cover's colours, the cover itself over them, or nearly black. */
enum class BackStyle(val label: String) { COLOUR("Colour"), COVER("Full cover"), DARK("Dark") }

/**
 * The look of the player, set on the Sound page and read by the main screens (web/android/shell/SoundRows.svelte), and
 * whether lyrics may be looked up online. Compose state: reading it recomposes on change.
 */
class UiPrefs private constructor(private val prefs: SharedPreferences) {
    private var backState by mutableStateOf(
        BackStyle.entries.firstOrNull { it.name == prefs.getString("backStyle", null) }
            ?: if (prefs.getBoolean("backdrop", true)) BackStyle.COLOUR else BackStyle.DARK,
    )
    private var lightState by mutableStateOf(prefs.getFloat("backLight", .5f))
    private var lookState by mutableStateOf(ThemeMode.entries.firstOrNull { it.name == prefs.getString("theme", null) } ?: ThemeMode.DARK)
    private var fineState by mutableStateOf(prefs.getBoolean("fineType", true))
    private var solidBarState by mutableStateOf(prefs.getBoolean("solidBar", false))
    /** The bottom bar and the mini player in the page's own colour instead of glass. */
    var solidBar: Boolean
        get() = solidBarState
        set(v) { solidBarState = v; prefs.edit().putBoolean("solidBar", v).apply() }
    private var takeState by mutableStateOf(prefs.getBoolean("coverTheme", true))
    var theme: ThemeMode
        get() = lookState
        set(v) { lookState = v; prefs.edit().putString("theme", v.name).apply() }
    /** Smaller, thinner type. */
    var fineType: Boolean
        get() = fineState
        set(v) { fineState = v; prefs.edit().putBoolean("fineType", v).apply() }
    /** An album's page takes its cover's colour all over. */
    var coverTheme: Boolean
        get() = takeState
        set(v) { takeState = v; prefs.edit().putBoolean("coverTheme", v).apply() }
    private var accentState by mutableStateOf(prefs.getInt("accent", app.dreepy.player.ui.theme.RED))
    var accent: Int
        get() = accentState
        set(v) { accentState = v; prefs.edit().putInt("accent", v).apply() }
    private var sizeState by mutableStateOf(SongSize.entries.firstOrNull { it.name == prefs.getString("songSize", null) } ?: SongSize.MEDIUM)
    var songSize: SongSize
        get() = sizeState
        set(v) { sizeState = v; prefs.edit().putString("songSize", v.name).apply() }
    private var barsState by mutableStateOf(prefs.getString("seek", "line") != "line")
    private var solidState by mutableStateOf(prefs.getBoolean("solid", false))
    private var fastState by mutableStateOf(prefs.getBoolean("fast", false))
    private var lyricsState by mutableStateOf(prefs.getBoolean("lyricsWeb", false))

    /** Album art in the background. */
    var backdrop: Boolean
        get() = backStyle != BackStyle.DARK
        set(v) { backStyle = if (!v) BackStyle.DARK else if (backStyle == BackStyle.DARK) BackStyle.COLOUR else backStyle }
    /** What lies behind Now Playing. */
    var backStyle: BackStyle
        get() = backState
        set(v) { backState = v; prefs.edit().putString("backStyle", v.name).apply() }
    /** How light that background is, 0 to 1; .5 as it was made. */
    var backLight: Float
        get() = lightState
        set(v) { lightState = v; prefs.edit().putFloat("backLight", v).apply() }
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
    private var intoTileState by mutableStateOf(prefs.getBoolean("anim.intoTile", false))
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

    private var looseState by mutableStateOf(prefs.getFloat("seekLoose", 1f))
    private var fadeCloseState by mutableStateOf(prefs.getBoolean("closeFade", false))
    private var badgeState by mutableStateOf(prefs.getBoolean("badgeOutput", false))
    private var homeState by mutableStateOf(prefs.getBoolean("homeFirst", true))
    private var artistState by mutableStateOf(prefs.getBoolean("artistWeb", true))
    /** How far a swipe of the song's loudness bars carries on: 0 they stop with the finger, 1 they run until touched. */
    var seekLoose: Float
        get() = looseState
        set(v) { looseState = v; prefs.edit().putFloat("seekLoose", v).apply() }
    /** Now Playing leaves by fading; false: it shrinks into the mini player. */
    var closeFade: Boolean
        get() = fadeCloseState
        set(v) { fadeCloseState = v; prefs.edit().putBoolean("closeFade", v).apply() }
    /** The badge under the seek bar names where the sound goes; false: what the file is. */
    var badgeOutput: Boolean
        get() = badgeState
        set(v) { badgeState = v; prefs.edit().putBoolean("badgeOutput", v).apply() }
    /** The app opens on Home; false: on the library. */
    var homeFirst: Boolean
        get() = homeState
        set(v) { homeState = v; prefs.edit().putBoolean("homeFirst", v).apply() }
    /** Artist pictures are looked up online (only the artist's name is sent). */
    var artistWeb: Boolean
        get() = artistState
        set(v) { artistState = v; prefs.edit().putBoolean("artistWeb", v).apply() }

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
