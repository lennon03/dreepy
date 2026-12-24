package app.dreepy.player.playback

import kotlinx.coroutines.flow.StateFlow

/** What the rest of the app needs to know about the USB DAC output (the `usb` package). */
interface UsbOutput : OutputProvider {
    val level: StateFlow<UsbLevel>
    /** The DAC's volume while there is one to move, else null. */
    val remoteVolume: StateFlow<RemoteVolume?>
    /** Called once by the app graph, so the output can pause and reload the player (a DAC left, the route changed). */
    fun attach(player: Player)
    /** A volume key (+1, -1) while the app is in front: true when the DAC took it. */
    fun volumeKey(direction: Int): Boolean
    /**
     * Ask after `open` returned null: true when the sound just left the DAC's driver, so the song must load on the
     * phone's output and wait for a press of play.
     */
    fun takeHold(): Boolean = false
}

/** `active`: the phone's volume does not reach the sound, so it is told as unreadable. `dacDb`: set only while the boost follows the DAC's volume. */
data class UsbLevel(val active: Boolean = false, val dacDb: Double? = null)
