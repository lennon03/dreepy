package app.dreepy.player.playback

/**
 * Whether the decoder gives as much sound as it is fed: the seconds that came out against the seconds of the file that went
 * in, for Diagnostics. 1 is right, 0.5 plays at twice the speed. 0 until a few seconds are there.
 */
object DecodeCheck {
    @Volatile var ratio = 0.0
        private set
    /** Which decoder, the width it says and the width it gives. */
    @Volatile var decoder = ""
    private var owner: Any? = null
    private var firstUs = -1L
    private var frames = 0L

    @Synchronized fun restart(of: Any) {
        if (owner === of) owner = null
    }

    @Synchronized fun add(of: Any, fedUs: Long, out: Long, rate: Int) {
        if (owner !== of) {
            owner = of
            firstUs = fedUs
            frames = 0
            ratio = 0.0
        }
        frames += out
        val fed = (fedUs - firstUs) / 1e6
        if (fed >= 5 && rate > 0) ratio = frames / rate.toDouble() / fed
    }
}
