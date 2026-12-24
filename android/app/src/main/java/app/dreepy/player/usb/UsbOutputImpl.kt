package app.dreepy.player.usb

import android.content.Context
import app.dreepy.player.playback.OpenedSink
import app.dreepy.player.playback.PcmFormat
import app.dreepy.player.playback.Player
import app.dreepy.player.playback.RemoteVolume
import app.dreepy.player.playback.UsbLevel
import app.dreepy.player.playback.UsbOutput
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/** Not written yet: no USB output. */
class UsbOutputImpl(context: Context, scope: CoroutineScope) : UsbOutput {
    override val level: StateFlow<UsbLevel> = MutableStateFlow(UsbLevel())
    override val remoteVolume: StateFlow<RemoteVolume?> = MutableStateFlow(null)
    override fun attach(player: Player) {}
    override fun volumeKey(direction: Int): Boolean = false
    override fun open(format: PcmFormat): OpenedSink? = null
}
