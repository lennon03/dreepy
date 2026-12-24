package app.dreepy.player.ui.sound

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
enum class SettingsPage { SOUND, LOUDNESS, LIBRARY, ADVANCED, GUIDE }

/** The pages, each with the title over it. */
enum class Page(val title: String) {
    SOUND("Sound"), LOUDNESS("Loudness"), EAR("Set by ear"), MAGIC("Magic finder"), EQUALIZER("Equalizer"),
    BOOST("Volume boost"), SPATIAL("Spatial audio"), LIBRARY("Library"), EXPORT("Export and reset"), LAB("Loudness lab"),
    ADVANCED("Advanced"), ABOUT("About"), SYNC("Sync with computer"), ANIMATIONS("Animations"), GUIDE("Guide"),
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
        SettingsPage.ADVANCED -> Page.ADVANCED
        SettingsPage.GUIDE -> Page.GUIDE
    }
    var stack by rememberSaveable(start) { mutableStateOf(first.name) }
    val pages = stack.split(',').map(Page::valueOf)
    val page = pages.last()
    fun go(next: Page) { stack = "$stack,${next.name}" }
    fun back() { if (pages.size > 1) stack = pages.dropLast(1).joinToString(",") { it.name } else onBack() }
    EarSession.attach(androidx.compose.ui.platform.LocalContext.current)
    var confirm by remember { mutableStateOf<Confirm?>(null) }
    // the page follows a Back gesture; the next one starts where it belongs
    val peek = peekBack(true) { back() }
    LaunchedEffect(stack) { peek.snapTo(0f) }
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
                Header(page.title, ::back)
                // a scroll position of its own for every page
                key(page) {
                    Column(
                        Modifier.fillMaxSize().imePadding().verticalScroll(rememberScrollState()).navigationBarsPadding()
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
        Page.LOUDNESS -> LoudnessPage(graph)
        Page.EAR -> EarPage(graph, go)
        Page.MAGIC -> MagicPage(graph)
        Page.EQUALIZER -> EqualizerPage(graph)
        Page.BOOST -> BoostPage(graph, go)
        Page.SPATIAL -> SpatialPage(graph)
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

@Composable
private fun Header(title: String, onBack: () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(
            Modifier.size(48.dp).clickable(role = Role.Button, onClick = onBack).semantics { contentDescription = "Back" },
            contentAlignment = Alignment.Center,
        ) { Text("‹", fontSize = 30.sp, color = Dreepy.text2) }
        Text(title, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
    }
}
