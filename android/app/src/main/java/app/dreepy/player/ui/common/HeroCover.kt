package app.dreepy.player.ui.common

import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import app.dreepy.player.ui.theme.Dreepy

/** The picture that flies, over the pages: the size of a header cover, drawn smaller towards the tile. */
@Composable
fun HeroCover(hero: Hero) {
    val move = hero.move ?: return
    val launch = move.launch
    Box(
        Modifier.size(240.dp).graphicsLayer {
            val from = launch.from
            val head = move.header ?: hero.headerRect.takeIf { it.width > 0f } ?: from
            val q = hero.t.value
            transformOrigin = TransformOrigin(0f, 0f)
            translationX = from.left + (head.left - from.left) * q
            translationY = from.top + (head.top - from.top) * q
            scaleX = (from.width + (head.width - from.width) * q) / size.width.coerceAtLeast(1f)
            scaleY = scaleX
            // the corners are the tile's at the tile and the header's in the header, however large it is drawn
            val small = if (from.width < 60.dp.toPx()) 6f else 10f
            shape = if (launch.round) CircleShape else RoundedCornerShape((small + (12f - small) * q).dp / scaleX.coerceAtLeast(.05f))
            clip = true
        }.clearAndSetSemantics {},
    ) {
        if (launch.icon != null) {
            Box(Modifier.fillMaxSize().background(Dreepy.bg2), contentAlignment = Alignment.Center) {
                Icon(launch.icon, size = 88.dp, color = Dreepy.textOff)
            }
        } else Cover(launch.art, 1024, Modifier.fillMaxSize(), 0.dp, fallbackSize = 80.dp, standIn = true)
    }
}
