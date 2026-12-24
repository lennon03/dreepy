package app.dreepy.player.usb

import android.app.Application
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Surface
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import app.dreepy.player.ui.theme.DreepyTheme
import app.dreepy.player.ui.usb.UsbCard
import com.github.takahirom.roborazzi.captureRoboImage
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h1100dp-xhdpi", application = Application::class)
class UsbSettingsTest {
    @get:Rule
    val compose = createComposeRule()

    private var switched: Boolean? = null
    private var ui by mutableStateOf(UsbUi(sdk = 35, devices = listOf(MixerDevice(1, "Fiio K3", listOf(Formats.Format(44100, 24))))))

    private fun show() = compose.setContent {
        DreepyTheme {
            Surface {
                Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp)) {
                    UsbCard(ui, false, { switched = it }, {}, {}, {}, {}, {}, {})
                }
            }
        }
    }

    @Test
    fun switchingOnAsksFirst() {
        show()
        compose.onNodeWithContentDescription("USB DAC output").performClick()
        compose.onNodeWithText("Turn your DAC or amplifier down first.").assertIsDisplayed()
        assertEquals(null, switched)
        compose.onRoot().captureRoboImage("build/screenshots/usb-warning.png")
        compose.onNodeWithText("Turn on").performClick()
        assertEquals(true, switched)
    }

    @Test
    fun onTheDriverWithItsVolume() {
        ui = ui.copy(
            on = true,
            active = true,
            status = UsbStatus(
                "Fiio K3", 96000, 24, 24, true, null, DriverStats(true, 1200, 0, 0, 0, ""), DacDb(-20.0, -64.0, 0.0), 0, 0, 96000, 4800,
            ),
        )
        show()
        compose.onNodeWithText("Direct to DAC").assertIsDisplayed()
        compose.onNodeWithText("-20 dB. The volume keys move it too").assertIsDisplayed()
        compose.onRoot().captureRoboImage("build/screenshots/usb-driver.png")
    }
}
