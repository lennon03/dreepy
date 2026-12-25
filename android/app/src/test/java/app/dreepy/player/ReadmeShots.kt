package app.dreepy.player

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Shader
import androidx.compose.material3.Text
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import app.dreepy.player.library.LyricLine
import app.dreepy.player.library.Lyrics
import app.dreepy.player.library.Song
import app.dreepy.player.playback.PlayerState
import app.dreepy.player.playback.Position
import app.dreepy.player.ui.Shell
import app.dreepy.player.ui.common.Nav
import app.dreepy.player.ui.library.FakeLibrary
import app.dreepy.player.ui.library.FakePlayer
import app.dreepy.player.ui.library.ListId
import app.dreepy.player.ui.player.PlayerVolume
import app.dreepy.player.ui.sound.SettingsPage
import app.dreepy.player.ui.sound.SettingsScreen
import app.dreepy.player.ui.sound.UiPrefs
import app.dreepy.player.ui.theme.DreepyTheme
import com.github.takahirom.roborazzi.captureRoboImage
import kotlin.coroutines.EmptyCoroutineContext
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * The README's pictures, with a made-up library and drawn covers: no real artists or songs. Run
 * `./gradlew :app:testDebugUnitTest --tests '*ReadmeShots'`, then copy app/build/screenshots/readme/ to android/screenshots/.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xhdpi", application = android.app.Application::class)
class ReadmeShots {
    @get:Rule
    val compose = createComposeRule()

    private class Album(val name: String, val artist: String, val year: Int, val style: Int, val hue: Float, val titles: List<String>)

    private val albums = listOf(
        Album("Low Tide Letters", "Velvet Harbour", 2019, 0, 205f, listOf("Salt and Lantern", "Paper Boats", "Harbour Lights at Four", "The Slow Ferry", "Seven Knots")),
        Album("Glass Orchard", "Orla Quint", 2017, 1, 140f, listOf("Windfall", "Pear Season", "Glasshouse", "Quiet Branches", "Cold Frame")),
        Album("Maps of Nowhere", "Moonlit Cartographers", 2021, 2, 265f, listOf("North of Here", "Folded Horizon", "Compass Rose", "Blank Margins")),
        Album("Copper Sundays", "The Brass Orchard", 2015, 3, 18f, listOf("Sunday Parade", "Copper Kettle", "Slow Waltz for Tuba", "Encore in Orange")),
        Album("Night Garden", "Lumen & Fern", 2023, 4, 172f, listOf("Moth Light", "Fern Hours", "Moonflower", "Under the Leaves", "Dawn Chorus")),
        Album("Citrus Weather", "Nine Tangerines", 2018, 5, 44f, listOf("Zest", "Pith and Peel", "Orange Hour", "Rind")),
        Album("Small Hours", "Paper Lantern Choir", 2020, 1, 328f, listOf("Hush", "Candle Math", "Lullaby for Engines", "Wick")),
        Album("Field Notes", "Static Meadow", 2022, 0, 36f, listOf("Hum", "Cricket Radio", "Long Grass", "Pylon Song")),
    )

    private val songs: List<Song> = albums.flatMapIndexed { a, album ->
        album.titles.mapIndexed { i, title ->
            val id = a * 10L + i + 1
            Song(
                id = id, uri = "content://x/$id", folderId = 1, dir = "Music/${album.artist}/${album.name}", fileName = "$id.flac",
                size = 1000, modified = 1, title = title, artist = album.artist, albumArtist = album.artist, album = album.name,
                trackNo = i + 1, year = album.year, genre = "Demo", composer = null, durationSec = 150.0 + (id * 37 % 140), hasArt = true,
                format = "flac", sampleRate = 96000, bits = 24, addedAt = 100L - a, plays = 0, playedAt = null,
            )
        }
    }

    /** A drawn cover: a two-colour ground and one of six simple figures. */
    private fun cover(song: Song, px: Int): Bitmap {
        val album = albums.first { it.name == song.album }
        val n = 768
        val b = Bitmap.createBitmap(n, n, Bitmap.Config.ARGB_8888)
        val c = Canvas(b)
        val s = n.toFloat()
        fun hsv(turn: Float, sat: Float, value: Float) = Color.HSVToColor(floatArrayOf((album.hue + turn + 360) % 360, sat, value))
        val ground = Paint().apply { shader = LinearGradient(0f, 0f, 0f, s, hsv(0f, .55f, .42f), hsv(35f, .7f, .16f), Shader.TileMode.CLAMP) }
        c.drawRect(0f, 0f, s, s, ground)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        fun fill(color: Int) { p.style = Paint.Style.FILL; p.color = color }
        fun hill(top: Float, lift: Float, color: Int) {
            fill(color)
            c.drawPath(Path().apply { moveTo(0f, top); cubicTo(s * .3f, top - lift, s * .6f, top + lift, s, top - lift * .4f); lineTo(s, s); lineTo(0f, s); close() }, p)
        }
        when (album.style) {
            0 -> {
                fill(hsv(170f, .45f, .97f)); c.drawCircle(s * .66f, s * .34f, s * .17f, p)
                hill(s * .58f, s * .07f, hsv(10f, .6f, .55f)); hill(s * .72f, -s * .06f, hsv(20f, .65f, .38f)); hill(s * .85f, s * .05f, hsv(30f, .7f, .22f))
            }
            1 -> for (row in 0..3) for (col in 0..3) {
                fill(hsv((row + col) * 14f - 30f, .45f + row * .1f, .95f - col * .1f))
                c.drawCircle(s * (.17f + col * .22f), s * (.17f + row * .22f), s * (.035f + .018f * ((row * 3 + col) % 4)), p)
            }
            2 -> {
                p.style = Paint.Style.STROKE; p.strokeWidth = s * .012f
                for (i in 1..9) { p.color = hsv(i * 9f, .35f, 1f - i * .05f); c.drawOval(s * (.5f - i * .065f), s * (.56f - i * .05f), s * (.5f + i * .06f), s * (.5f + i * .045f), p) }
            }
            3 -> {
                for (i in 4 downTo 1) { fill(hsv(i * 12f, .75f - i * .06f, .55f + i * .09f)); c.drawCircle(s * .5f, s * .66f, s * .085f * i, p) }
                fill(hsv(35f, .7f, .14f)); c.drawRect(0f, s * .66f, s, s, p)
                for (i in 0..3) { fill(hsv(i * 8f, .6f, .9f)); c.drawRect(s * (.14f + i * .05f), s * (.71f + i * .065f), s * (.86f - i * .05f), s * (.73f + i * .065f), p) }
            }
            4 -> for (i in 0..11) {
                fill(hsv(if (i % 3 == 0) 120f else i * 6f, .5f, .5f + (i % 5) * .11f))
                c.save(); c.rotate(i * 30f, s * .5f, s * .52f); c.drawOval(s * .46f, s * (.12f + (i % 2) * .07f), s * .54f, s * .47f, p); c.restore()
            }
            else -> {
                for (i in 0..7) { fill(hsv(if (i % 2 == 0) 0f else 18f, .75f, .98f)); c.drawArc(s * .2f, s * .2f, s * .8f, s * .8f, i * 45f + 3f, 39f, true, p) }
                fill(hsv(10f, .15f, 1f)); c.drawCircle(s * .5f, s * .5f, s * .05f, p)
            }
        }
        val size = px.coerceIn(1, n)
        return if (size == n) b else Bitmap.createScaledBitmap(b, size, size, true)
    }

    private val library = FakeLibrary(songs, emptyList(), ::cover).apply {
        lyricsText = Lyrics(
            listOf(
                "The harbour lights are low", "and the ferry hums along", "salt on every window", "a lantern at the door",
                "we count the quiet buoys", "until the tide is turned", "nobody says it's morning", "but the gulls have heard",
                "so hold the rope a little", "the water's taking time", "we are nearly home now", "we are nearly home",
            ).mapIndexed { i, line -> LyricLine(i * 9.0, line) },
            true, "file",
        )
    }
    private val player = FakePlayer()
    private val nav = Nav()

    private val volume = object : PlayerVolume {
        override var level = .7f
        override val steps = 15
        override fun set(level: Float) { this.level = level }
    }

    private fun show() {
        val prefs = UiPrefs.of(ApplicationProvider.getApplicationContext())
        prefs.seekBars = true
        prefs.backdrop = true
        val queue = songs.take(9)
        player.state.value = PlayerState(queue = queue, index = 2, playing = true, output = "Phone speaker")
        player.position.value = Position(47.0, queue[2].durationSec)
        player.history.value = queue.take(2)
        compose.setContent {
            DreepyTheme { Shell(library, player, nav, volume, prefs, {}, EmptyCoroutineContext) { page, _ -> Text("$page") } }
        }
        compose.waitForIdle()
    }

    private fun settle() {
        compose.mainClock.advanceTimeBy(2000)
        compose.waitForIdle()
    }

    private fun shot(name: String) {
        settle()
        compose.onRoot().captureRoboImage("build/screenshots/readme/$name.png")
    }

    @Test
    fun albums() {
        show()
        compose.runOnUiThread { nav.openList(ListId.ALBUMS) }
        shot("albums")
    }

    @Test
    fun nowPlayingAndLyrics() {
        show()
        compose.onNodeWithContentDescription("Open Now Playing").performClick()
        shot("now-playing")
        compose.onNodeWithContentDescription("Lyrics").performClick()
        settle()
        shot("lyrics")
    }

    @Test
    fun sound() {
        val context = ApplicationProvider.getApplicationContext<android.content.Context>()
        context.getSystemService(android.media.AudioManager::class.java).setStreamVolume(android.media.AudioManager.STREAM_MUSIC, 12, 0)
        val graph = AppGraph(context)
        compose.setContent { DreepyTheme { androidx.compose.runtime.CompositionLocalProvider(app.dreepy.player.ui.common.LocalCompute provides kotlin.coroutines.EmptyCoroutineContext) { SettingsScreen(graph, SettingsPage.SOUND) {} } } }
        shot("sound")
    }
}
