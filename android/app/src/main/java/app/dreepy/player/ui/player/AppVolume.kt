package app.dreepy.player.ui.player

import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.player.AppGraph
import kotlin.math.roundToInt
import kotlinx.coroutines.delay

/** The slider's volume over the app's parts: the DAC's while it has one of its own, else the phone's. */
@Composable
fun rememberAppVolume(graph: AppGraph): PlayerVolume {
    val phone by graph.sound.volume.collectAsStateWithLifecycle()
    val dac by graph.usb.remoteVolume.collectAsStateWithLifecycle()
    val live by graph.sound.live.collectAsStateWithLifecycle()
    val levels = remember { Levels() }
    levels.over = when {
        live.silent -> "Over your volume limit: the sound is cut."
        live.capCutDb < -0.05 -> "Above your volume limit: it gets no louder, Dreepy holds it at the limit."
        else -> null
    }
    val remote = dac
    LaunchedEffect(phone, remote) {
        if (remote == null) {
            levels.shown = phone.scalar.toFloat()
            levels.count = phone.steps
        } else while (true) {
            // the DAC's keys move it without telling anyone
            levels.count = remote.max
            levels.shown = remote.current().toFloat() / remote.max.coerceAtLeast(1)
            delay(300)
        }
    }
    return remember(graph, levels, remote) {
        object : PlayerVolume {
            override val level: Float get() = levels.shown
            override val steps: Int get() = levels.count
            override val over: String? get() = levels.over
            override fun set(level: Float) {
                val index = (level.coerceIn(0f, 1f) * levels.count).roundToInt()
                levels.shown = index.toFloat() / levels.count.coerceAtLeast(1)
                if (remote != null) remote.set(index) else graph.phoneVolume.ask(index)
            }
        }
    }
}

private class Levels {
    var shown by mutableFloatStateOf(0f)
    var count by mutableIntStateOf(15)
    var over by mutableStateOf<String?>(null)
}
