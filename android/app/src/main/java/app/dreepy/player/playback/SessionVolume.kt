package app.dreepy.player.playback

import android.media.VolumeProvider

/**
 * The media session's volume: the phone's, or a DAC's own while its driver runs. One provider serves one DAC, and every new
 * level is told to the session at once (`VolumeProvider.setCurrentVolume`), from the keys in the app too. Main thread.
 */
internal class SessionVolume(private val local: () -> Unit, private val remote: (VolumeProvider) -> Unit) {
    private var to: RemoteVolume? = null
    var provider: VolumeProvider? = null
        private set

    fun route(next: RemoteVolume?) {
        to = next
        if (next == null) {
            provider = null
            local()
            return
        }
        val same = provider?.takeIf { it.maxVolume == next.max }
        if (same != null) {
            same.currentVolume = next.current()
            return
        }
        val p = object : VolumeProvider(VOLUME_CONTROL_ABSOLUTE, next.max, next.current()) {
            override fun onSetVolumeTo(volume: Int) = turn { it.set(volume) }
            override fun onAdjustVolume(direction: Int) {
                if (direction != 0) turn { it.step(Integer.signum(direction)) }
            }

            private fun turn(how: (RemoteVolume) -> Unit) {
                val dac = to ?: return
                how(dac)
                currentVolume = dac.current()
            }
        }
        provider = p
        remote(p)
    }

    /** Says the level again (a change the flow did not carry). */
    fun refresh() {
        provider?.let { p -> to?.let { p.currentVolume = it.current() } }
    }
}
