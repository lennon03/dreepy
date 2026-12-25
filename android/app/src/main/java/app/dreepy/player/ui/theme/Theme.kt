package app.dreepy.player.ui.theme

import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.unit.Density
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.material3.lightColorScheme
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import app.dreepy.player.R

/** Every colour that changes with the theme: dark, light, or made from the cover of the album a page shows. */
data class Palette(
    val light: Boolean,
    val frame: Color, val bg1: Color, val bg2: Color, val bg3: Color, val border: Color, val elev: Color,
    val text: Color, val text2: Color, val textOff: Color,
    val primary: Color, val primaryText: Color,
    /** What is on, chosen or playing: icons, words and thin lines. */
    val lit: Color,
    /** The filled part of a slider, a switch that is on. */
    val toggled: Color,
    val rowCurrent: Color, val rowSelected: Color,
    val good: Color, val warn: Color, val error: Color, val track: Color,
    /** White on dark, black on light: veils and hairlines are this, mostly see-through. */
    val ink: Color,
    val glass: Color, val glassSolid: Color,
)

val DarkPalette = Palette(
    light = false,
    frame = Color(0xFF010102), bg1 = Color(0xFF121213), bg2 = Color(0xFF242425), bg3 = Color(0xFF303032),
    border = Color(0xAC282829), elev = Color(0xFF1A1A1B),
    text = Color(0xFFF1F2F4), text2 = Color(0xFFB1B3B9), textOff = Color(0xFF8F8F9B),
    primary = Color(0xFF3766AD), primaryText = Color(0xFFE0E7F7), lit = Color(0xFF6EA8FF), toggled = Color(0xFF507FC4),
    rowCurrent = Color(0xFF1F1F21), rowSelected = Color(0xFF1B294A),
    good = Color(0xFF63C58D), warn = Color(0xFFD8AB2C), error = Color(0xFFF06262), // 4.5:1 also on the glass
    track = Color(0xFF302F35), ink = Color.White, glass = Color(0xA81C1C22), glassSolid = Color(0xFF222226),
)

val LightPalette = Palette(
    light = true,
    frame = Color(0xFFFFFFFF), bg1 = Color(0xFFF4F4F6), bg2 = Color(0xFFEBEBEF), bg3 = Color(0xFFDFDFE5),
    border = Color(0xFFDDDDE2), elev = Color(0xFFFBFBFD),
    text = Color(0xFF111113), text2 = Color(0xFF5C5D65), textOff = Color(0xFF85858F),
    primary = Color(0xFF2B62B5), primaryText = Color(0xFFFFFFFF), lit = Color(0xFF1563D8), toggled = Color(0xFF2F78E0),
    rowCurrent = Color(0xFFEFEFF3), rowSelected = Color(0xFFD9E6FF),
    good = Color(0xFF1F7F4C), warn = Color(0xFF8A6A00), error = Color(0xFFB92B2B),
    track = Color(0xFFD5D5DC), ink = Color.Black, glass = Color(0x80FAFAFC), glassSolid = Color(0xFFF2F2F5),
)

/** Red unless another is chosen; blue is what the palettes themselves are drawn in. */
const val BLUE = 0xFF6EA8FF.toInt()
const val RED = 0xFFFD1E5D.toInt()
val ACCENTS = listOf(RED, BLUE, 0xFFE3B23C.toInt(), 0xFFE952DE.toInt(), 0xFF7AFDD6.toInt())

/** The palette with another accent. It is darkened on light, or lightened on dark, as far as it takes to be read. */
fun Palette.accented(accent: Int): Palette {
    if (accent == BLUE) return this
    val chosen = Color(accent)
    var read = chosen
    var n = 0
    while (n++ < 12 && if (light) read.luminance() > .2f else read.luminance() < .22f) read = lerp(read, if (light) Color.Black else Color.White, .12f)
    return copy(
        lit = read, toggled = read,
        primary = chosen, primaryText = if (chosen.luminance() > .3f) Color.Black else Color.White,
        rowSelected = chosen.copy(alpha = if (light) .2f else .28f).compositeOver(frame),
    )
}

/** A page in an album's own colour: everything on it is that colour, or black or white over it, whichever reads. */
fun coverPalette(ground: Color): Palette {
    val bright = ground.luminance() > .3f
    val ink = if (bright) Color.Black else Color.White
    fun over(a: Float) = ink.copy(alpha = a).compositeOver(ground)
    return (if (bright) LightPalette else DarkPalette).copy(
        frame = ground, bg1 = over(.05f), bg2 = over(.10f), bg3 = over(.16f), border = ink.copy(alpha = .14f), elev = over(.07f),
        text = ink, text2 = ink.copy(alpha = .74f), textOff = ink.copy(alpha = .56f),
        primary = ink, primaryText = ground, lit = ink, toggled = ink,
        rowCurrent = over(.09f), rowSelected = over(.2f), error = if (bright) LightPalette.error else Color(0xFFFFB4AB),
        track = ink.copy(alpha = .22f), ink = ink, glass = ground.copy(alpha = .72f), glassSolid = over(.08f),
    )
}

val LocalPalette = staticCompositionLocalOf { DarkPalette }

/** How large a song is in a list: the row's and the cover's height (dp), the title's and the line under it (sp). */
enum class SongSize(val label: String, val row: Int, val cover: Int, val title: Int, val sub: Int) {
    SMALL("Small", 48, 36, 13, 12),
    MEDIUM("Medium", 54, 42, 14, 12),
    BIG("Big", 64, 48, 16, 14),
}

val LocalSongSize = staticCompositionLocalOf { SongSize.MEDIUM }

/** The colours in force where this is read. */
object Dreepy {
    val frame: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.frame
    val bg1: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.bg1
    val bg2: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.bg2
    val bg3: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.bg3
    val border: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.border
    val elev: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.elev
    val text: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.text
    val text2: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.text2
    val textOff: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.textOff
    val primary: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.primary
    val primaryText: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.primaryText
    val lit: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.lit
    val toggled: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.toggled
    val rowCurrent: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.rowCurrent
    val rowSelected: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.rowSelected
    val good: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.good
    val warn: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.warn
    val error: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.error
    val track: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.track
    val ink: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.ink
}

private val Inter = FontFamily(
    Font(R.font.inter_regular, FontWeight.Normal),
    Font(R.font.inter_medium, FontWeight.Medium),
    Font(R.font.inter_semibold, FontWeight.SemiBold),
    Font(R.font.inter_bold, FontWeight.Bold),
)

/** The same, each weight drawn one step lighter. */
private val InterFine = FontFamily(
    Font(R.font.inter_regular, FontWeight.Normal),
    Font(R.font.inter_regular, FontWeight.Medium),
    Font(R.font.inter_medium, FontWeight.SemiBold),
    Font(R.font.inter_semibold, FontWeight.Bold),
)

/** How much smaller all type is when it is fine. */
private const val FINE = .92f

/** Digits of one width, so times and columns of numbers do not jump. */
private const val TNUM = "tnum"

/** Inter as the web version sets it: no letter spacing (Material adds some), a little less on large type. */
private fun style(size: Int, line: Int, weight: FontWeight, spacing: Float = 0f) = TextStyle(
    fontFamily = Inter, fontWeight = weight, fontSize = size.sp, lineHeight = line.sp, letterSpacing = spacing.sp, fontFeatureSettings = TNUM,
)

private val type = Typography(
    displayLarge = style(56, 64, FontWeight.Bold, -1f),
    displayMedium = style(44, 52, FontWeight.Bold, -.8f),
    displaySmall = style(36, 44, FontWeight.Bold, -.6f),
    headlineLarge = style(32, 40, FontWeight.Bold, -.5f),
    headlineMedium = style(28, 36, FontWeight.Bold, -.4f),
    headlineSmall = style(24, 30, FontWeight.Bold, -.3f),
    titleLarge = style(20, 26, FontWeight.Bold, -.2f),
    titleMedium = style(16, 22, FontWeight.SemiBold),
    titleSmall = style(14, 20, FontWeight.SemiBold),
    // what a Text has that says nothing: the line follows the size, so small print is not spread out
    bodyLarge = style(16, 24, FontWeight.Normal).copy(lineHeight = 1.4.em),
    bodyMedium = style(15, 21, FontWeight.Normal),
    bodySmall = style(13, 18, FontWeight.Normal),
    labelLarge = style(14, 20, FontWeight.Medium),
    labelMedium = style(13, 18, FontWeight.Medium),
    labelSmall = style(11, 16, FontWeight.Medium),
)

private val fineType = type.run {
    fun TextStyle.fine() = copy(fontFamily = InterFine)
    Typography(
        displayLarge.fine(), displayMedium.fine(), displaySmall.fine(), headlineLarge.fine(), headlineMedium.fine(), headlineSmall.fine(),
        titleLarge.fine(), titleMedium.fine(), titleSmall.fine(), bodyLarge.fine(), bodyMedium.fine(), bodySmall.fine(),
        labelLarge.fine(), labelMedium.fine(), labelSmall.fine(),
    )
}

private fun schemeOf(p: Palette) = (if (p.light) lightColorScheme() else darkColorScheme()).copy(
    primary = p.lit, onPrimary = p.frame, primaryContainer = p.primary, onPrimaryContainer = p.primaryText,
    secondaryContainer = p.bg3, onSecondaryContainer = p.text, background = p.frame, onBackground = p.text,
    surface = p.frame, onSurface = p.text, onSurfaceVariant = p.text2, surfaceContainerLowest = p.frame,
    surfaceContainerLow = p.bg1, surfaceContainer = p.elev, surfaceContainerHigh = p.bg2, surfaceContainerHighest = p.bg3,
    outline = p.textOff, outlineVariant = p.border, error = p.error,
)

/** The app's look. `fine`: smaller, thinner type. */
@Composable
fun DreepyTheme(palette: Palette = DarkPalette, fine: Boolean = false, content: @Composable () -> Unit) {
    val density = LocalDensity.current
    val scaled = remember(density, fine) { Density(density.density, density.fontScale * if (fine) FINE else 1f) }
    MaterialTheme(colorScheme = schemeOf(palette), typography = if (fine) fineType else type) {
        CompositionLocalProvider(LocalPalette provides palette, LocalDensity provides scaled, LocalContentColor provides palette.text, content = content)
    }
}

/** Other colours for a part of the screen; the type stays. */
@Composable
fun Recolour(palette: Palette, content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = schemeOf(palette), typography = MaterialTheme.typography) {
        CompositionLocalProvider(LocalPalette provides palette, LocalContentColor provides palette.text, content = content)
    }
}
