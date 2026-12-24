package app.dreepy.player.ui.sound

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.core.MathResult
import app.dreepy.core.Settings
import app.dreepy.core.TrackLevel
import app.dreepy.player.AppGraph

/** What every page reads: the settings, what the chain does now, and the song's loudness. */
data class Now(val s: Settings, val live: MathResult, val track: TrackLevel?) {
    /** Asked for many times on a page, worked out once. */
    val scale: Scale by lazy(LazyThreadSafetyMode.NONE) { Scale(s) }
}

@Composable
fun rememberNow(graph: AppGraph): Now {
    val s by graph.sound.settings.collectAsStateWithLifecycle()
    val live by graph.sound.live.collectAsStateWithLifecycle()
    val player by graph.player.state.collectAsStateWithLifecycle()
    val song = player.current
    val track = remember(song?.id, song?.trackGainDb, song?.loudnessLufs) {
        song?.let { TrackLevel(it.trackGainDb, it.loudnessLufs) }
    }
    return remember(s, live, track) { Now(s, live, track) }
}
