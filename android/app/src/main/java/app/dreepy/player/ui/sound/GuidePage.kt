package app.dreepy.player.ui.sound

import android.content.res.AssetManager
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.dreepy.player.ui.theme.Dreepy
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.heading

/** A part of a guide page: the little markdown the pages use. */
sealed class GuideBlock {
    data class Heading(val text: String, val level: Int) : GuideBlock()
    data class Item(val text: String) : GuideBlock()
    data class Text(val text: String) : GuideBlock()
}

fun guideBlocks(markdown: String): List<GuideBlock> = markdown.lineSequence().map(String::trim).filter(String::isNotEmpty).map {
    when {
        it.startsWith("## ") -> GuideBlock.Heading(it.substring(3), 2)
        it.startsWith("# ") -> GuideBlock.Heading(it.substring(2), 1)
        it.startsWith("- ") -> GuideBlock.Item(it.substring(2))
        else -> GuideBlock.Text(it)
    }
}.toList()

/** The pages in `assets/guide`, in the order of their file names, each with its first heading. */
fun guidePages(assets: AssetManager): List<Pair<String, List<GuideBlock>>> = assets.list("guide").orEmpty().sorted().map { name ->
    val blocks = guideBlocks(assets.open("guide/$name").use { it.readBytes().decodeToString() })
    ((blocks.first() as GuideBlock.Heading).text) to blocks.drop(1)
}

/** The app's own guide (the web's covers the website, extension and helper), inside the settings so the music goes on. */
@Composable
fun GuidePage() {
    val context = LocalContext.current
    val pages = remember { guidePages(context.assets) }
    var open by rememberSaveable { mutableStateOf<String?>(null) }
    BackHandler(open != null) { open = null }
    val page = pages.firstOrNull { it.first == open }
    if (page == null) Card {
        pages.forEachIndexed { i, (title, _) ->
            if (i > 0) Divider()
            NavRow(title) { open = title }
        }
    } else {
        NavRow("All pages") { open = null }
        Card {
            Block {
                Text(page.first, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                for (b in page.second) when (b) {
                    is GuideBlock.Heading -> Text(b.text, Modifier.padding(top = 14.dp, bottom = 4.dp).semantics { heading() }, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                    is GuideBlock.Item -> Row(Modifier.padding(top = 4.dp).semantics(mergeDescendants = true) {}) {
                        Text("•", Modifier.padding(end = 8.dp), color = Dreepy.text2, fontSize = 14.sp)
                        Text(b.text, fontSize = 14.sp, lineHeight = 21.sp)
                    }
                    is GuideBlock.Text -> Text(b.text, Modifier.padding(top = 8.dp), fontSize = 14.sp, lineHeight = 21.sp)
                }
            }
        }
    }
}
