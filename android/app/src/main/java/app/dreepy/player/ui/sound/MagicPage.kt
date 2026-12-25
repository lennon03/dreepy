package app.dreepy.player.ui.sound

import app.dreepy.player.ui.common.Segments
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import app.dreepy.player.ui.common.Button
import androidx.compose.material3.MaterialTheme
import app.dreepy.player.ui.common.SoftButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.core.MagicResult
import app.dreepy.core.MaxFrom
import app.dreepy.core.Settings
import app.dreepy.core.VolumeGroup
import app.dreepy.core.applyMagic
import app.dreepy.core.computeLevel
import app.dreepy.core.curveShape
import app.dreepy.core.findMagicValues
import app.dreepy.core.flatAtDb
import app.dreepy.core.fullAtDb
import app.dreepy.core.gearName
import app.dreepy.core.maxFromSpecs
import app.dreepy.core.setEstimated
import app.dreepy.core.setUnknown
import app.dreepy.player.AppGraph
import app.dreepy.player.sound.SoundStore
import app.dreepy.player.ui.theme.Dreepy
import kotlin.math.abs
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private const val MAGIC_MIN_DB = 40.0
private const val MAGIC_MAX_DB = 110.0
private const val MAGIC_DEFAULT_DB = 75.0

/** The last Magic value finder run, kept while the app is open, so it can be seen and undone. */
data class MagicRun(val change: GroupChange, val result: MagicResult)

object Magic {
    var last by mutableStateOf<MagicRun?>(null)
    private var ramp: Job? = null

    private fun boosts(graph: AppGraph): Map<String, Double> = graph.sound.live.value.groups.associate { it.id to it.boostDb }

    private fun settle(sound: SoundStore) {
        ramp?.cancel()
        ramp = null
        sound.update { it.copy(boostEase = null) }
    }

    /**
     * Runs a change that may raise the boost at this volume. What it adds then comes in over 3 seconds, never at once.
     * The share that is in is never saved, so closing the app meanwhile leaves the new values.
     */
    fun easeIn(graph: AppGraph, change: () -> Unit) {
        val s = graph.sound.now
        val before = boosts(graph)
        settle(graph.sound)
        change()
        // what the chain will do with the new values (the live flow may not have caught up yet)
        val after = computeAfter(graph)
        var share = 1.0
        for ((id, db) in after) {
            val was = max(0.0, before[id] ?: 0.0)
            if (db > was + 1) share = min(share, was / db)
        }
        if (share == 1.0) return
        val profile = graph.sound.now.profileId
        graph.sound.update { it.copy(boostEase = share) }
        ramp = graph.scope.launch {
            for (step in 1..30) {
                delay(100)
                if (graph.sound.now.profileId != profile) break
                graph.sound.update { it.copy(boostEase = share + (1 - share) * step / 30) }
            }
            graph.sound.update { it.copy(boostEase = null) }
        }
    }

    private fun computeAfter(graph: AppGraph): Map<String, Double> {
        val s = graph.sound.now
        val live = graph.sound.live.value
        val track = graph.player.state.value.current?.let { app.dreepy.core.TrackLevel(it.trackGainDb, it.loudnessLufs) }
        return atLevel(s, track, live.levelDb).groups.associate { it.id to it.boostDb }
    }
}

/** A group's boost in dB at a level. */
private fun boostAt(s: Settings, g: VolumeGroup, db: Double, amount: Double): Double {
    val below = flatAtDb(s) - db
    val full = fullAtDb(g, s)
    val u = if (below <= 0) 0.0 else if (full > 0) min(1.0, below / full) else 1.0
    return largestGain(g) * amount * curveShape(g.curve, g.power, u, g.params)
}

@Composable
fun MagicPage(graph: AppGraph) {
    val now = rememberNow(graph)
    val volume by graph.sound.volume.collectAsStateWithLifecycle()
    val follow by graph.sound.followPhone.collectAsStateWithLifecycle()
    val s = now.s
    val g = s.gear
    val ready = follow && volume.available
    Card { ProfileRow(graph, now) }
    Card(Modifier.padding(top = 12.dp)) {
        Text("Fits bass and treble to your gear. An estimate: your ears decide.", Modifier.padding(16.dp), style = Hint)
        Divider()
        // ----- 1: what you listen on -----
        val typed = StepGear(graph, now)
        Divider()
        // ----- 2: the level now -----
        val muted = s.playerVolumeDb <= PLAYER_MIN_DB || volume.muted
        val level = if (muted || now.live.silent) null else now.live.levelDb.roundToInt().toDouble()
        Block {
            Text("2. Phone volume", style = MaterialTheme.typography.titleSmall)
            if (ready) Text("${Math.round(volume.scalar * 100)}% · ${level?.let { "about ${it.roundToInt()} dB at your ear" } ?: "silent"}", style = Hint)
            else if (!follow) SoftButton(onClick = { graph.sound.setFollowPhone(true) }) { Text("Follow phone volume") }
            else Text("Phone volume unreadable.", style = Hint)
        }
        Divider()
        // ----- 3: the volume that sounds right -----
        val ref = s.magicRefDb ?: MAGIC_DEFAULT_DB
        fun setRef(db: Double) = graph.sound.update { it.copy(magicRefDb = db.roundToInt().toDouble().coerceIn(MAGIC_MIN_DB, MAGIC_MAX_DB)) }
        Block {
            Text("3. The volume that sounds right", style = MaterialTheme.typography.titleSmall)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("At your ear", Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
                NumberField(ref, MAGIC_MIN_DB..MAGIC_MAX_DB, 1.0, ::setRef, "Volume that sounds right, dB", 0, unit = "dB")
            }
            SoftButton(enabled = ready && level != null, onClick = { setRef(level!!) }) { Text("Use the volume now") }
            var error by remember { mutableStateOf("") }
            Button(enabled = ready && !g.estimated, modifier = Modifier.fillMaxWidth(), onClick = {
                val (lo, hi) = chartRange(graph.sound.now)
                val result = findMagicValues(graph.sound.now.groups, graph.sound.now.magicRefDb ?: MAGIC_DEFAULT_DB, hi, lo)
                if (result == null) error = "No group to fit: turn on a group with a filter."
                else {
                    error = ""
                    Magic.easeIn(graph) { Magic.last = MagicRun(graph.sound.changeGroups { applyMagic(it, result, newProfileId()) }, result) }
                }
            }) { Text("Find my values") }
            if (error.isNotEmpty()) Note(error, Dreepy.error)
            else if (g.estimated && !typed) Text("Needs step 1.", style = Hint)
            else if (!ready) Text("Needs step 2.", style = Hint)
        }
        Magic.last?.let { Result(graph, now, it) }
    }
}

/** Step 1: the specs or the loudest level. Returns whether something usable was typed. */
@Composable
private fun StepGear(graph: AppGraph, now: Now): Boolean {
    val follow by graph.sound.followPhone.collectAsStateWithLifecycle()
    val s = now.s
    val g = s.gear
    // numbers somebody gave: exact gear, or set aside only while the phone volume is not followed
    val known = !g.estimated || g.exactLater
    var how by remember { mutableStateOf(if (g.maxFrom == MaxFrom.DB) "max" else "v") }
    val draft = remember(s.profileId) { mutableStateOf(mapOf<String, Double>()) }
    fun value(f: String): Double? = draft.value[f] ?: if (!known) null else when (f) {
        "sens" -> g.sensitivityDb
        "vrms" -> g.ampVrms
        "max" -> g.startingGainDb
        else -> null
    }
    val converted = if (how == "mw") value("mw")?.let { mw -> value("ohm")?.let { ohm -> Math.round((mw + 10 * log10(1000 / ohm)) * 10) / 10.0 } } else null
    // what the fields say: the loudest level, and the specs it comes from
    fun typed(): Pair<Double, Pair<Double, Double>?>? {
        if (how == "max") return value("max")?.let { it to null }
        val sens = if (how == "mw") converted else value("sens")
        val vrms = value("vrms")
        return if (sens != null && vrms != null) maxFromSpecs(sens, vrms) to (sens to vrms) else null
    }
    // only while the phone volume is followed (else they wait in the fields)
    fun apply() {
        val (top, specs) = typed() ?: return
        if (!follow) return
        val from = if (specs != null) MaxFrom.SPECS else MaxFrom.DB
        val have = graph.sound.now.gear
        if (!have.estimated && !have.unknown && have.startingGainDb == top && have.maxFrom == from &&
            (specs == null || (have.sensitivityDb == specs.first && have.ampVrms == specs.second))) return
        Magic.easeIn(graph) {
            graph.sound.update { start ->
                var next = foldCap(start, graph.sound.live.value)
                if (next.gear.unknown) next = setUnknown(next, false)
                if (next.gear.estimated) next = setEstimated(next.copy(gear = next.gear.copy(exactLater = false)), false)
                var gear = next.gear.copy(startingGainDb = top, maxFrom = from)
                if (specs != null) gear = gear.copy(sensitivityDb = specs.first, ampVrms = specs.second)
                next.copy(gear = gear)
            }
        }
    }
    androidx.compose.runtime.LaunchedEffect(follow) { if (follow && draft.value.isNotEmpty()) apply() }
    Block {
        Text("1. Your ${if (g.kind == app.dreepy.core.GearKind.IEM) "IEM" else gearName(g.kind).lowercase()} and amp", style = MaterialTheme.typography.titleSmall)
        Segments(listOf("v" to "dB/Vrms", "mw" to "dB/mW", "max" to "Max dB"), how, { how = it })
        @Composable
        fun field(f: String, label: String, unit: String, range: ClosedFloatingPointRange<Double>, hint: String) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
                OptionalNumber(value(f), range, label, hint, unit) { draft.value = draft.value + (f to it); apply() }
            }
        }
        if (how == "max") field("max", "Loudest it plays", "dB", 60.0..180.0, "e.g. 118…")
        else {
            if (how == "v") field("sens", "Sensitivity", "dB/Vrms", 60.0..160.0, "e.g. 121…")
            else {
                field("mw", "Sensitivity", "dB/mW", 50.0..150.0, "e.g. 106…")
                field("ohm", "Impedance", "Ω", 1.0..2000.0, "e.g. 32…")
            }
            field("vrms", "Amp output", "Vrms", 0.05..50.0, "e.g. 1…")
        }
        val t = typed()
        val line = if (t != null) "Loudest: ${trimNumber(t.first)}\u00a0dB" else if (!g.estimated) "Loudest: ${trimNumber(g.startingGainDb)}\u00a0dB" else ""
        val also = converted?.let { "${trimNumber(it)}\u00a0dB/Vrms" } ?: ""
        if (line.isNotEmpty() || also.isNotEmpty()) Text(listOf(line, also).filter { it.isNotEmpty() }.joinToString(" · "), style = Hint)
    }
    return typed() != null
}

@Composable
private fun Result(graph: AppGraph, now: Now, run: MagicRun) {
    val s = now.s
    val result = run.result
    val undoable = canUndo(run.change, s)
    val profile = s.profiles.firstOrNull { it.id == run.change.after.profileId }?.name.orEmpty()
    Divider()
    Block {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(if (undoable) "Saved in $profile" else "Last result", Modifier.weight(1f), fontWeight = FontWeight.Medium)
            SoftButton(enabled = undoable, onClick = { Magic.easeIn(graph) { if (graph.sound.undoChange(run.change)) Magic.last = null } }) { Text("Undo") }
        }
        val levels = (0..24).map { result.lowDb + (result.flatDb - result.lowDb) * it / 24 }
        for (m in result.groups) {
            val index = s.groups.indexOfFirst { it.id == m.id }
            val after = s.groups.getOrNull(index)
            val old = run.change.before.groups.firstOrNull { it.id == m.id }
            val was = old?.let { o -> levels.map { boostAt(run.change.before, o, it, run.change.before.boostAmount) } }.orEmpty()
            val isNow = after?.let { a -> levels.map { boostAt(s, a, it, 1.0) } }.orEmpty()
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Column(Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Dot(groupColor(index), 8.dp)
                        Text(after?.name ?: m.name, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    val end = isNow.lastOrNull() ?: 0.0
                    Text("Up to ${formatDb(isNow.firstOrNull() ?: 0.0)} as you turn down" + if (abs(end) >= 0.05) ", ${formatDb(end)} already at ${now.scale.text(result.flatDb)}" else "", style = MaterialTheme.typography.bodySmall)
                    Text("Before: up to ${formatDb(was.firstOrNull() ?: 0.0)}", style = Hint)
                }
                Spark(was, isNow, groupColor(index))
            }
        }
        Text("Curves run quiet to loud. Grey: before." + if (!s.volumeEqEnabled) " Volume boost is off, so you do not hear it yet." else "", style = Hint)
    }
}

@Composable
private fun Spark(was: List<Double>, isNow: List<Double>, color: androidx.compose.ui.graphics.Color) {
    val before = Dreepy.textOff
    Canvas(Modifier.size(84.dp, 36.dp)) {
        val all = was + isNow
        val span = max(1.0, all.maxOfOrNull { abs(it) } ?: 1.0)
        val below = all.any { it < 0 }
        fun path(ys: List<Double>) = polyline(
            ys.indices.map { it * size.width / (ys.size - 1) },
            ys.map { (if (below) size.height / 2 - (it / span) * (size.height / 2 - 1) else size.height - 1 - (it / span) * (size.height - 2)).toFloat() },
        )
        if (was.size > 1) drawPath(path(was), before, style = Stroke(1.75.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(3.dp.toPx(), 3.dp.toPx()))))
        if (isNow.size > 1) drawPath(path(isNow), color, style = Stroke(1.75.dp.toPx()))
    }
}
