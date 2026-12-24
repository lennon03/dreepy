package app.dreepy.player

import androidx.compose.material3.Text
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import app.dreepy.player.ui.theme.DreepyTheme
import com.github.takahirom.roborazzi.captureRoboImage
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The JVM UI harness works: Compose draws under Robolectric and Roborazzi writes a picture of it. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xhdpi", application = android.app.Application::class)
class ThemeSmokeTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun drawsText() {
        compose.setContent { DreepyTheme { Text("Dreepy") } }
        compose.onNodeWithText("Dreepy").assertIsDisplayed()
        compose.onRoot().captureRoboImage("build/screenshots/smoke.png")
    }
}
