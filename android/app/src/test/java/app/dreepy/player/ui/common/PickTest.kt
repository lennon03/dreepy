package app.dreepy.player.ui.common

import android.content.ActivityNotFoundException
import android.content.Context
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContract
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.app.ActivityOptionsCompat
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowToast

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class PickTest {
    @Test
    fun aPhoneWithoutAPickerSaysSoInsteadOfCrashing() {
        val none = object : ActivityResultLauncher<Array<String>>() {
            override fun launch(input: Array<String>, options: ActivityOptionsCompat?) = throw ActivityNotFoundException()
            override fun unregister() {}
            override val contract: ActivityResultContract<Array<String>, *> = ActivityResultContracts.OpenDocument()
        }
        none.open(ApplicationProvider.getApplicationContext<Context>(), arrayOf("audio/*"))
        assertTrue(ShadowToast.getTextOfLatestToast().contains("file picker"))
    }
}
