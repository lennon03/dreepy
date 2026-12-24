package app.dreepy.player.ui.sound

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.dreepy.core.CurveKind

/** What the preview shows, kept while the app is open. */
object Preview {
    var view by mutableStateOf("volume") // or "response"
    var follow by mutableStateOf(true)
    var slider by mutableStateOf<Double?>(null)
    var earId by mutableStateOf<String?>(null)
    var fitKind by mutableStateOf(CurveKind.POWER)
    var showFit by mutableStateOf(false)
}
