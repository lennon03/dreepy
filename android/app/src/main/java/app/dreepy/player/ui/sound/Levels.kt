package app.dreepy.player.ui.sound

import app.dreepy.core.LevelInput
import app.dreepy.core.LevelRange
import app.dreepy.core.Marker
import app.dreepy.core.MathResult
import app.dreepy.core.Settings
import app.dreepy.core.TrackLevel
import app.dreepy.core.VolumeGroup
import app.dreepy.core.computeLevel
import app.dreepy.core.flatAtDb
import app.dreepy.core.fullAtDb
import app.dreepy.core.levelPercent
import app.dreepy.core.percentRange
import app.dreepy.core.sortedMarkers
import app.dreepy.core.volumeCapDb
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

// Levels as the screens show and move them (web/eq/util.ts). All audio math is the core's.

const val SR = 48000.0
const val PLAYER_MIN_DB = -60.0
const val MAX_GAIN = 20.0
const val MIN_Q = 0.1
const val MAX_Q = 20.0
const val MIN_FREQ = 20.0
const val MAX_FREQ = 20000.0
const val MAX_FILTERS = 32
const val MARKER_LOW = -20.0
const val MARKER_HIGH = 120.0

/** A song as loud as the reference: what is described when nothing plays. */
val TYPICAL = TrackLevel(trackGainDb = 0.0, loudnessLufs = -18.0)

/** Without what the level math does not read, so graphs can ask it many times. */
fun Settings.slim(): Settings = copy(profiles = emptyList(), earResults = emptyList())

/** The range a percentage runs over: the quietest marker to flat (web util.levelRange). */
fun levelRange(s: Settings): LevelRange {
    val r = percentRange(s.markers)
    val flat = flatAtDb(s)
    return if (r == null) LevelRange(flat - 40, flat) else if (flat > r.minDb) LevelRange(r.minDb, flat) else r
}

/** Conversions between a level at the ear and percent, for one settings value. */
class Scale(val range: LevelRange) {
    constructor(s: Settings) : this(levelRange(s))

    fun pct(db: Double): Double = levelPercent(db, range)
    fun db(pct: Double): Double = range.minDb + (pct / 100) * (range.maxDb - range.minDb)

    /** "49%": nothing below 0 or over 100 is a volume, so those are said in words. */
    fun text(db: Double): String {
        val p = pct(db).roundToInt()
        return if (p < 0) "Below 0%" else if (p > 100) "Over 100%" else "$p%"
    }

    /** A difference between two levels in percent points (rounded up when it is a minimum to reach). */
    fun gap(db: Double, up: Boolean = false): String {
        val p = abs(db) / (range.maxDb - range.minDb) * 100
        return "${if (up) ceil(p - 1e-9).toInt() else p.roundToInt()}%"
    }
}

/** A marker's colour index: the loudest is always the cap colour, the others cycle. -1 = cap. */
data class Mark(val id: String, val name: String, val db: Double, val color: Int)

fun marksOf(markers: List<Marker>): List<Mark> {
    val sorted = sortedMarkers(markers)
    return sorted.mapIndexed { i, m -> Mark(m.id, m.name, m.db, if (i == sorted.lastIndex) -1 else i % 5) }
}

/** Where a marker may be set: the loudest stays above the others, and the others below it. */
fun markerBounds(markers: List<Marker>, id: String): Pair<Double, Double> {
    val list = sortedMarkers(markers)
    val top = list.lastOrNull()
    val second = list.getOrNull(list.size - 2)
    return if (top?.id == id) Pair(second?.let { it.db + 1 } ?: MARKER_LOW, MARKER_HIGH)
    else Pair(MARKER_LOW, top?.let { it.db - 1 } ?: MARKER_HIGH)
}

/** Replaces the markers without changing the sound: what refers to a marker that is gone keeps the value it had. */
fun setMarkers(s: Settings, next: List<Marker>): Settings {
    val ids = next.map { it.id }.toSet()
    val flat = flatAtDb(s)
    fun gone(id: String?) = !id.isNullOrEmpty() && id !in ids
    fun keep(groups: List<VolumeGroup>) = groups.map { g ->
        if (!gone(g.fullAtMarker)) g else {
            val d = fullAtDb(g, s).coerceIn(0.01, 200.0)
            g.copy(fullAtDb = d, fullAtLevelDb = flat - d, fullAtMarker = null)
        }
    }
    var gear = s.gear
    if (gone(gear.flatAtMarker)) gear = gear.copy(flatAtDb = flat.coerceIn(-100.0, 300.0), flatAtMarker = null)
    return s.copy(markers = next, gear = gear, groups = keep(s.groups), profiles = s.profiles.map { it.copy(groups = keep(it.groups)) })
}

/**
 * The same `computeLevel` the audio uses, at another level at the ear: the level is moved by shifting the system volume
 * input, so no formula is repeated. Nothing is written and no sound changes.
 */
fun atLevel(
    s: Settings,
    track: TrackLevel?,
    levelDb: Double,
    override: Map<String, Double>? = null,
    peakDb: Double? = null,
): MathResult {
    val slim = s.slim()
    val t = track ?: TYPICAL
    // a what-if at a chosen level: the volume cap would move the base and give the wrong level
    val base = computeLevel(LevelInput(slim, 0.0, t, SR, noCap = true)).levelDb
    return computeLevel(LevelInput(slim, levelDb - base, t, SR, noCap = true, peakDb = peakDb, boostOverride = override))
}

/** [atLevel] at each of these levels: many at once cost half, as the base is the same for all. */
fun atLevels(s: Settings, track: TrackLevel?, levels: List<Double>): List<MathResult> {
    val slim = s.slim()
    val t = track ?: TYPICAL
    val base = computeLevel(LevelInput(slim, 0.0, t, SR, noCap = true)).levelDb
    return levels.map { computeLevel(LevelInput(slim, it - base, t, SR, noCap = true)) }
}

private fun lowDb(s: Settings): Double =
    s.markers.minOfOrNull { it.db }?.let { it - s.lowMarginDb } ?: (flatAtDb(s) - 40)

/** Range of the preview's level slider: up to flat, or the volume cap when that is lower. */
fun previewRange(s: Settings): Pair<Double, Double> {
    val low = lowDb(s)
    val hi = min(volumeCapDb(s), max(flatAtDb(s), low + 5))
    return Pair(min(low, hi - 5), hi)
}

/** Levels shown by the volume change preview: up to flat. */
fun chartRange(s: Settings): Pair<Double, Double> {
    val f = flatAtDb(s)
    return Pair(min(lowDb(s), f - 5), f)
}

/** Why nothing is boosted now, as the graphs say it; "" while something is. */
fun offText(s: Settings): String = if (!s.volumeEqEnabled || s.boostAmount < 0.025) "Volume boost is off" else ""

/** Level at the ear the player volume alone can reach now: from almost muted to full, at most the volume cap. */
fun reachDb(s: Settings, live: MathResult): Pair<Double, Double> {
    val at0 = live.levelDb - live.capCutDb - s.playerVolumeDb
    return Pair(at0 + PLAYER_MIN_DB + 1, min(at0, volumeCapDb(s)))
}

/** Moves the player volume (never the system volume) so the level at the ear is `db`, as far as it goes. */
fun atPlayerLevel(s: Settings, live: MathResult, db: Double): Settings {
    val at0 = live.levelDb - live.capCutDb - s.playerVolumeDb
    val (lo, hi) = reachDb(s, live)
    return s.copy(playerVolumeDb = (db.coerceIn(min(lo, hi), hi) - at0).coerceIn(PLAYER_MIN_DB, 0.0))
}

/** Lowers the player volume by what the volume cap cuts now, so sound cannot jump louder when the cap lets go. */
fun foldCap(s: Settings, live: MathResult): Settings =
    s.copy(playerVolumeDb = max(PLAYER_MIN_DB, s.playerVolumeDb + min(0.0, live.capCutDb)))

/** The player volume as its slider shows it. */
fun playerVolumeText(db: Double): String =
    if (db <= PLAYER_MIN_DB) "Muted" else "${max(1, (app.dreepy.core.dbToPos(db, PLAYER_MIN_DB, 0.0) * 100).roundToInt())}%"

/** The group's gain at full boost: its largest enabled filter, with its sign; 0 when the group is off. */
fun largestGain(g: VolumeGroup): Double = app.dreepy.core.largestGainDb(g)
