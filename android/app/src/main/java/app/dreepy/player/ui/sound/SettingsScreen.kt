package app.dreepy.player.ui.sound

import android.content.Context
import androidx.compose.ui.platform.LocalContext
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import app.dreepy.player.ui.common.Anim
import app.dreepy.player.ui.common.EaseOut
import app.dreepy.player.ui.common.LocalMotion
import app.dreepy.player.ui.common.TopBar
import app.dreepy.player.ui.common.ms
import app.dreepy.player.ui.usb.UsbSettings
import app.dreepy.player.ui.common.peekBack
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.dreepy.player.AppGraph
import app.dreepy.player.ui.sync.SyncScreen
import app.dreepy.player.ui.theme.Dreepy
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.Role

/** Where the settings are entered. */
enum class SettingsPage { SOUND, LOUDNESS, LIBRARY, USB, ADVANCED, GUIDE, SPATIAL }

/** The pages, each with the title over it. */
enum class Page(val title: String) {
    SOUND("Settings"), LOUDNESS("Loudness"), EAR("Set by ear"), MAGIC("Magic finder"), EQUALIZER("Equalizer"),
    BOOST("Volume boost"), SPATIAL("Spatial audio"), LIBRARY("Library"), EXPORT("Export and reset"), LAB("Loudness lab"),
    USB("USB DAC"), LOOK("Appearance"), ADVANCED("Advanced"), ABOUT("About"), SYNC("Sync with computer"), ANIMATIONS("Animations"), GUIDE("Guide"), VIEW_3D("3D view"),
}

/**
 * The page the settings were last on, with the way back from it, kept over restarts. Opened at the root, they reopen there;
 * opened at a page of their own (a menu's link), they open at that page.
 */
object LastSettings {
    private fun prefs(context: Context) = context.getSharedPreferences("settingsPage", Context.MODE_PRIVATE)

    fun save(context: Context, stack: List<Page>) = prefs(context).edit().putString("stack", stack.joinToString(",") { it.name }).apply()

    /** The pages to open the root with: the root first, then where one was. Pages that no longer exist are left out. */
    fun restore(context: Context): List<Page> {
        val kept = prefs(context).getString("stack", null).orEmpty().split(',').mapNotNull { n -> Page.entries.firstOrNull { it.name == n } }
        return if (kept.firstOrNull() == Page.SOUND) kept else listOf(Page.SOUND) + kept
    }
}

/**
 * All the settings: the Sound page and its pages. It handles Back inside itself and calls `onBack` when Back leaves the page
 * it was entered at.
 */
@Composable
fun SettingsScreen(graph: AppGraph, start: SettingsPage, onBack: () -> Unit) {
    val first = when (start) {
        SettingsPage.SOUND -> Page.SOUND
        SettingsPage.LOUDNESS -> Page.LOUDNESS
        SettingsPage.LIBRARY -> Page.LIBRARY
        SettingsPage.USB -> Page.USB
        SettingsPage.ADVANCED -> Page.ADVANCED
        SettingsPage.GUIDE -> Page.GUIDE
        SettingsPage.SPATIAL -> Page.SPATIAL
    }
    val context = LocalContext.current
    var stack by rememberSaveable(start) {
        mutableStateOf((if (first == Page.SOUND) LastSettings.restore(context) else listOf(first)).joinToString(",") { it.name })
    }
    val pages = stack.split(',').map(Page::valueOf)
    LaunchedEffect(stack) { LastSettings.save(context, pages) }
    val page = pages.last()
    fun go(next: Page) { stack = "$stack,${next.name}" }
    fun back() { if (pages.size > 1) stack = pages.dropLast(1).joinToString(",") { it.name } else onBack() }
    EarSession.attach(context)
    var confirm by remember { mutableStateOf<Confirm?>(null) }
    // the page follows a Back gesture; the next one starts where it belongs
    val peek = peekBack(true) { back() }
    LaunchedEffect(stack) { peek.snapTo(0f) }
    // a page comes in from its side: one layer moves, only the page that comes is there
    val moves = LocalMotion.current[Anim.SETTINGS]
    val was = remember { intArrayOf(pages.size) }
    val way = remember(stack) { (if (pages.size >= was[0]) 1 else -1).also { was[0] = pages.size } }
    val shown = remember { arrayOf(stack) }
    val enter = remember(stack) { Animatable(if (moves && shown[0] != stack) 0f else 1f).also { shown[0] = stack } }
    val length = ms(240)
    LaunchedEffect(enter) { enter.animateTo(1f, tween(length, easing = EaseOut)) }
    CompositionLocalProvider(LocalConfirm provides { confirm = it }) {
        Surface(Modifier.fillMaxSize(), color = Dreepy.frame, contentColor = Dreepy.text) {
            if (page == Page.SYNC) SyncScreen(graph, ::back)
            else Column(
                Modifier.fillMaxSize().semantics { paneTitle = page.title }.graphicsLayer {
                    translationX = peek.value * .2f * size.width
                    scaleX = 1f - .08f * peek.value
                    scaleY = scaleX
                }.statusBarsPadding(),
            ) {
                TopBar(page.title, ::back)
                // a scroll position of its own for every page
                key(page) {
                    Column(
                        Modifier.fillMaxSize().graphicsLayer {
                            val v = enter.value
                            alpha = v
                            translationX = way * (1f - v) * .16f * size.width
                        }.imePadding().verticalScroll(rememberScrollState()).navigationBarsPadding()
                            .padding(horizontal = 12.dp).padding(bottom = 32.dp),
                    ) { PageBody(graph, page, ::go) }
                }
            }
        }
        confirm?.let { ConfirmDialog(it) { confirm = null } }
    }
}

private val TUNING = setOf(Page.SOUND, Page.LOUDNESS, Page.EAR, Page.MAGIC, Page.EQUALIZER, Page.BOOST)

@Composable
private fun PageBody(graph: AppGraph, page: Page, go: (Page) -> Unit) {
    // the pages one tunes the sound on
    if (page in TUNING) AbStrip(graph, always = page == Page.EAR)
    when (page) {
        Page.SOUND -> SoundPage(graph, go)
        Page.USB -> UsbSettings(graph)
        Page.LOOK -> LookPage(go)
        Page.LOUDNESS -> LoudnessPage(graph)
        Page.EAR -> EarPage(graph, go)
        Page.MAGIC -> MagicPage(graph)
        Page.EQUALIZER -> EqualizerPage(graph)
        Page.BOOST -> BoostPage(graph, go)
        Page.SPATIAL -> {
            Card { NavRow("3D view", "The speakers in a room") { go(Page.VIEW_3D) } }
            SpatialPage(graph)
        }
        Page.VIEW_3D -> View3dPage(graph)
        Page.LIBRARY -> LibraryPage(graph) { go(Page.SYNC) }
        Page.EXPORT -> ExportPage(graph)
        Page.LAB -> LabPage(graph)
        Page.ADVANCED -> AdvancedPage(graph, go)
        Page.ABOUT -> AboutPage()
        Page.SYNC -> {}
        Page.ANIMATIONS -> AnimationsPage()
        Page.GUIDE -> GuidePage()
    }
}
