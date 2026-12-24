package app.dreepy.player.ui.common

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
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
    val corner = if (launch.round) 1000.dp else 12.dp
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
        }.clearAndSetSemantics {},
    ) {
        if (launch.icon != null) {
            Box(Modifier.fillMaxSize().clip(RoundedCornerShape(corner)).background(Dreepy.bg2), contentAlignment = Alignment.Center) {
                Icon(launch.icon, size = 112.dp, color = Dreepy.text2)
            }
        } else Cover(launch.art, 1024, Modifier.fillMaxSize(), corner, fallbackSize = 80.dp, standIn = true)
    }
}
