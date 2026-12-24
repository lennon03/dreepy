package app.dreepy.player.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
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
    val accent = Color(0xFF8FB4EA)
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

private val base = Typography()
/** Digits of one width, so times and columns of numbers do not jump. */
private const val TNUM = "tnum"
private val type = Typography(
    displayLarge = base.displayLarge.copy(fontFamily = Inter),
    displayMedium = base.displayMedium.copy(fontFamily = Inter),
    displaySmall = base.displaySmall.copy(fontFamily = Inter),
    headlineLarge = base.headlineLarge.copy(fontFamily = Inter, fontWeight = FontWeight.SemiBold),
    headlineMedium = base.headlineMedium.copy(fontFamily = Inter, fontWeight = FontWeight.SemiBold),
    headlineSmall = base.headlineSmall.copy(fontFamily = Inter, fontWeight = FontWeight.SemiBold),
    titleLarge = base.titleLarge.copy(fontFamily = Inter, fontWeight = FontWeight.SemiBold, fontFeatureSettings = TNUM),
    titleMedium = base.titleMedium.copy(fontFamily = Inter, fontFeatureSettings = TNUM),
    titleSmall = base.titleSmall.copy(fontFamily = Inter, fontFeatureSettings = TNUM),
    bodyLarge = base.bodyLarge.copy(fontFamily = Inter, fontFeatureSettings = TNUM),
    bodyMedium = base.bodyMedium.copy(fontFamily = Inter, fontFeatureSettings = TNUM),
    bodySmall = base.bodySmall.copy(fontFamily = Inter, fontFeatureSettings = TNUM),
    labelLarge = base.labelLarge.copy(fontFamily = Inter, fontFeatureSettings = TNUM),
    labelMedium = base.labelMedium.copy(fontFamily = Inter, fontFeatureSettings = TNUM),
    labelSmall = base.labelSmall.copy(fontFamily = Inter, fontFeatureSettings = TNUM),
)

/** Dark whatever the phone's theme is. */
@Composable
fun DreepyTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = darkColorScheme(
            primary = Dreepy.accent,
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
