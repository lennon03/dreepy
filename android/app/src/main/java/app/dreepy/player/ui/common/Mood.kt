package app.dreepy.player.ui.common

import android.graphics.Bitmap
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalContext
import app.dreepy.player.library.Song
import app.dreepy.player.ui.sound.UiPrefs
import app.dreepy.player.ui.theme.LocalPalette
import app.dreepy.player.ui.theme.Palette
import app.dreepy.player.ui.theme.coverPalette

/**
 * The colour a cover is mostly about: of a 4 by 4 reduction, the strong colours count for more than the grey ones. A bright
 * one stays as it is (black is written on it); another is darkened until white reads on it.
 */
fun moodOf(image: ImageBitmap): Color? = try {
    val source = image.asAndroidBitmap()
    val readable = if (source.config == Bitmap.Config.HARDWARE) source.copy(Bitmap.Config.ARGB_8888, false) else source
    val small = Bitmap.createScaledBitmap(readable, 4, 4, true)
    var r = 0f
    var g = 0f
    var b = 0f
    var all = 0f
    for (i in 0 until 16) {
        val c = Color(small.getPixel(i % 4, i / 4))
        val weight = .08f + (maxOf(c.red, c.green, c.blue) - minOf(c.red, c.green, c.blue)).let { it * it }
        r += c.red * weight
        g += c.green * weight
        b += c.blue * weight
        all += weight
    }
    var mood = Color(r / all, g / all, b / all)
    if (mood.luminance() <= .45f) {
        var n = 0
        while (mood.luminance() > .12f && n++ < 8) mood = lerp(mood, Color.Black, .15f)
    }
    mood
} catch (e: IllegalArgumentException) {
    null
}

private fun between(a: Palette, b: Palette, t: Float) = if (t >= 1f) b else {
    fun mix(x: Color, y: Color) = lerp(x, y, t)
    (if (t < .5f) a else b).copy(
        frame = mix(a.frame, b.frame), bg1 = mix(a.bg1, b.bg1), bg2 = mix(a.bg2, b.bg2), bg3 = mix(a.bg3, b.bg3),
        border = mix(a.border, b.border), elev = mix(a.elev, b.elev), text = mix(a.text, b.text), text2 = mix(a.text2, b.text2),
        textOff = mix(a.textOff, b.textOff), lit = mix(a.lit, b.lit), ink = mix(a.ink, b.ink), glass = mix(a.glass, b.glass),
        glassSolid = mix(a.glassSolid, b.glassSolid), rowCurrent = mix(a.rowCurrent, b.rowCurrent),
    )
}

/** The theme of an album's page, faded in from the app's own; null where pages keep the app's. */
@Composable
fun rememberCoverPalette(art: Song?): Palette? {
    val on = UiPrefs.of(LocalContext.current).coverTheme
    val image = rememberCover(art.takeIf { on }, 96)
    val mood = remember(image) { image?.let(::moodOf) } ?: return null
    val own = LocalPalette.current
    val to = remember(mood) { coverPalette(mood) }
    val t = remember(mood) { Animatable(0f) }
    val length = ms(450)
    LaunchedEffect(mood) { t.animateTo(1f, tween(length)) }
    return between(own, to, t.value)
}
