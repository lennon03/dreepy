package app.dreepy.player.ui.theme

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

/** Hummingbird's default colours, as the web version's theme.css has them. */
object Dreepy {
    val frame = Color(0xFF010102)
    val bg1 = Color(0xFF121213)
    val bg2 = Color(0xFF242425)
    val bg3 = Color(0xFF303032)
    val border = Color(0xAC282829)
    val elev = Color(0xFF1A1A1B)
    val text = Color(0xFFF1F2F4)
    val text2 = Color(0xFFB1B3B9)
    val textOff = Color(0xFF8F8F9B)
    val primary = Color(0xFF3766AD)
    val primaryText = Color(0xFFE0E7F7)
    /** What is on, chosen or playing: icons, words and thin lines. */
    val lit = Color(0xFF6EA8FF)
    /** The filled part of a slider, a switch that is on. */
    val toggled = Color(0xFF507FC4)
    val rowCurrent = Color(0xFF1F1F21)
    val rowSelected = Color(0xFF1B294A)
    val good = Color(0xFF63C58D)
    val warn = Color(0xFFD8AB2C)
    val error = Color(0xFFF06262) // 4.5:1 also on the glass
    val track = Color(0xFF302F35)
}

private val Inter = FontFamily(
    Font(R.font.inter_regular, FontWeight.Normal),
    Font(R.font.inter_medium, FontWeight.Medium),
    Font(R.font.inter_semibold, FontWeight.SemiBold),
    Font(R.font.inter_bold, FontWeight.Bold),
)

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

/** Dark whatever the phone's theme is. */
@Composable
fun DreepyTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = darkColorScheme(
            primary = Dreepy.lit,
            onPrimary = Dreepy.frame,
            primaryContainer = Dreepy.primary,
            onPrimaryContainer = Dreepy.primaryText,
            secondaryContainer = Dreepy.bg3,
            onSecondaryContainer = Dreepy.text,
            background = Dreepy.frame,
            onBackground = Dreepy.text,
            surface = Dreepy.frame,
            onSurface = Dreepy.text,
            onSurfaceVariant = Dreepy.text2,
            surfaceContainerLowest = Dreepy.frame,
            surfaceContainerLow = Dreepy.bg1,
            surfaceContainer = Dreepy.elev,
            surfaceContainerHigh = Dreepy.bg2,
            surfaceContainerHighest = Dreepy.bg3,
            outline = Color(0xFF545459),
            outlineVariant = Dreepy.border,
            error = Dreepy.error,
        ),
        typography = type,
        content = content,
    )
}
