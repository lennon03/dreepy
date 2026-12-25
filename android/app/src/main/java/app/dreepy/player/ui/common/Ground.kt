package app.dreepy.player.ui.common

import androidx.compose.ui.graphics.compositeOver
import app.dreepy.player.ui.theme.LocalPalette
import app.dreepy.player.ui.theme.Dreepy
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Color
import app.dreepy.player.library.Song
import app.dreepy.player.ui.player.tintOf

/** The colour behind the library's screens: black, or a dark shade of the playing album. */
val LocalGround = staticCompositionLocalOf<State<Color>> { mutableStateOf(Color.Black) }

/** Fills with that colour. It is read while drawing, so a change of song fades without anything being composed again. */
@Composable
fun Modifier.ground(): Modifier {
    val color = LocalGround.current
    return drawBehind { drawRect(color.value) }
}

/** The ground for a song; `on`: the tint is asked for. */
@Composable
fun rememberGround(song: Song?, on: Boolean): State<Color> {
    val plain = Dreepy.frame
    val light = LocalPalette.current.light
    val image = rememberCover(song.takeIf { on }, 96)
    // while the next song's cover is being read, the last colour stays
    val last = remember(plain) { arrayOf(plain) }
    last[0] = when {
        !on || song == null || !song.hasArt -> plain
        image != null -> remember(image, plain) { tintOf(image).let { if (light) it.copy(alpha = .14f).compositeOver(plain) else it } }
        else -> last[0]
    }
    return animateColorAsState(last[0], tween(ms(400, Anim.SONG)), label = "ground")
}
