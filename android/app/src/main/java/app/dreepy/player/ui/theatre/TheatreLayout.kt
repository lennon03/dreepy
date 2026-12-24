package app.dreepy.player.ui.theatre

/** Theatre mode's layout (web/player/theatre/layout.ts, from Hummingbird's src/ui/theater.rs). Pure; sizes are dp. */
object TheatreLayout {
    const val HEADER = 30f
    const val INSET = 6f
    const val SPACING = 32f
    const val ART_GAP = 28f
    const val THUMB = 56f
    private const val INFO = 60f
    private const val PROGRESS = 34f
    private const val TRANSPORT = 64f
    private const val VOLUME = 34f
    private const val GAP = 10f
    /** Song info, seek bar, transport and volume, as stacked under large art. */
    private const val CONTROLS = INFO + GAP + PROGRESS + GAP + TRANSPORT + GAP + VOLUME
    private const val COMPACT = THUMB + GAP + PROGRESS + GAP + TRANSPORT
    private const val VOLUME_ROW = GAP + VOLUME
    const val MIN_ART = 160f
    const val MAX_ART = 560f
    const val MIN_COLUMN = 300f

    enum class Mode { SINGLE, DOUBLE, TRIPLE }
    enum class Panel { LYRICS, QUEUE }

    sealed class Playback {
        data class Large(val art: Float) : Playback()
        data class Compact(val volume: Boolean) : Playback()
    }

    sealed class Panels {
        data class Stacked(val width: Float) : Panels()
        data class Side(val queueWidth: Float) : Panels()
    }

    sealed class Body {
        data class Alone(val playback: Playback) : Body()
        /** One column: a thumbnail row, one panel, then the controls. */
        data class Single(val panel: Panel) : Body()
        data class Columns(val playback: Playback, val playbackWidth: Float, val panels: Panels) : Body()
    }

    data class Result(val mode: Mode, val body: Body, val padding: Float)

    fun mode(width: Float, height: Float): Mode {
        val ratio = width / maxOf(height, 1f)
        if (ratio < .75f || width < 760f) return Mode.SINGLE
        return if (ratio <= 1.5f || width < 1100f) Mode.DOUBLE else Mode.TRIPLE
    }

    /** What the one-column layout shows; lyrics win when both are on. */
    fun singleView(queue: Boolean, lyrics: Boolean): Panel? = if (lyrics) Panel.LYRICS else if (queue) Panel.QUEUE else null

    /** `width` and `height` are the window's, less the inset on both sides. */
    fun compute(width: Float, height: Float, queue: Boolean, lyrics: Boolean): Result {
        val padding = if (width < 520f || height < 420f) 20f else 28f
        val bodyWidth = width - padding * 2
        val bodyHeight = height - HEADER - padding * 1.5f
        fun playback(available: Float): Playback {
            val art = minOf(available, bodyHeight - CONTROLS - ART_GAP, MAX_ART)
            return if (art >= MIN_ART) Playback.Large(art) else Playback.Compact(bodyHeight >= COMPACT + VOLUME_ROW)
        }
        fun alone() = Body.Alone(playback(bodyWidth))
        fun columns(w: Float, panels: Panels) = Body.Columns(playback(w), w, panels)

        val mode = mode(width, height)
        val body = if (mode == Mode.SINGLE) {
            val panel = singleView(queue, lyrics)
            if (panel != null && bodyHeight >= COMPACT + VOLUME_ROW + 140) Body.Single(panel) else alone()
        } else if (!queue && !lyrics) alone()
        else if (mode == Mode.TRIPLE && queue && lyrics) {
            columns((bodyWidth * .32f).coerceIn(MIN_COLUMN, MAX_ART), Panels.Side((bodyWidth * .26f).coerceIn(280f, 480f)))
        } else {
            val panelWidth = (width * .42f).coerceIn(300f, 560f)
            columns(bodyWidth - panelWidth - SPACING, Panels.Stacked(panelWidth))
        }
        return Result(mode, body, padding)
    }
}
