package app.dreepy.player.ui.sound

import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.clickable
import androidx.compose.foundation.background
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.clip
import app.dreepy.player.ui.common.Segments
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import app.dreepy.player.ui.common.Button
import androidx.compose.material3.MaterialTheme
import app.dreepy.player.ui.common.SoftButton
import androidx.compose.material3.Text
import app.dreepy.player.ui.common.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.core.Answer
import app.dreepy.core.EarPoint
import app.dreepy.core.EarResult
import app.dreepy.core.Guess
import app.dreepy.core.Question
import app.dreepy.core.VolumeGroup
import app.dreepy.core.compareBestAt
import app.dreepy.core.compareFirstGuesses
import app.dreepy.core.compareNarrow
import app.dreepy.core.comparePlan
import app.dreepy.core.compareVersions
import app.dreepy.core.earFitAt
import app.dreepy.core.earRows
import app.dreepy.core.flatAtDb
import app.dreepy.core.louderByDb
import app.dreepy.player.AppGraph
import app.dreepy.player.playback.Loop
import app.dreepy.player.ui.theme.Dreepy
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sign
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.foundation.layout.widthIn
import androidx.compose.ui.text.style.TextOverflow

private const val GAP = 8.0 // dB between the two volumes
private const val PART_S = 4.0 // seconds of the song

private data class Step(val ids: List<String>, val guesses: Map<String, List<Guess>>, val a: Double, val b: Double, val n: Int)

/**
 * Set by ear by comparing: a few seconds of the song loop, first at the loud volume, then as A and B at a quieter one, and you
 * press the one that sounds closer. The volume only moves between the two chosen before Play was pressed.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun EarCompare(graph: AppGraph) {
    val now = rememberNow(graph)
    val player by graph.player.state.collectAsStateWithLifecycle()
    val position by graph.player.position.collectAsStateWithLifecycle()
    val s = now.s
    val cur = player.current
    val confirm = LocalConfirm.current
    val groups = tunable(now)
    val marks = marksOf(s.markers)
    val lo = chartRange(s).first
    val hi = min(chartRange(s).second, reachDb(s, now.live).second)
    var quietAt by remember { mutableStateOf<Double?>(null) } // null: from the markers
    var loudAt by remember { mutableStateOf<Double?>(null) }
    val loud = (loudAt ?: marks.getOrNull(marks.size - 2)?.db ?: hi).coerceIn(lo + GAP, max(lo + GAP, hi))
    val quiet = (quietAt ?: marks.getOrNull(1)?.db ?: lo).coerceIn(lo, loud - GAP)
    val possible = hi - lo >= GAP

    var run by remember { mutableStateOf<List<Step>>(emptyList()) } // the last is now, the others are for Back
    var scales by remember { mutableStateOf<Map<String, Double>>(emptyMap()) }
    var side by remember { mutableStateOf("loud") }
    var hold by remember { mutableStateOf(false) }
    var saved by remember { mutableStateOf<EarResult?>(null) }
    var startVol by remember { mutableStateOf<Double?>(null) }
    var songId by remember { mutableStateOf<Long?>(null) }
    var turn by remember { mutableStateOf(0) }
    var last by remember { mutableDoubleStateOf(0.0) }

    val step = run.lastOrNull()
    val asked: List<Question> = step?.let { comparePlan(it.ids) }.orEmpty()
    val done = step != null && step.n >= asked.size
    val q = if (step != null && !done) asked[step.n] else null
    val turns = if (done) listOf("on", "off", "on", "off", "loud") else listOf("loud", "A", "B", "A", "B")

    fun levelOf(at: Double) = loud - (loud - quiet) * at
    fun atOf(level: Double) = (loud - level) / (loud - quiet)
    fun best(id: String, at: Double) = (compareBestAt(step!!.guesses.getValue(id), at).mean * (scales[id] ?: 1.0)).coerceIn(-20.0, 20.0)
    // what is saved: the boost at four volumes. The curve through them is what "On" plays.
    val points = if (step == null) emptyList() else listOf(1.0, 0.66, 0.33, 0.0).map { at ->
        val level = Math.round(levelOf(at) * 10) / 10.0
        EarPoint(level, null, now.scale.text(levelOf(at)), step.ids.associateWith { Math.round(best(it, at) * 10) / 10.0 })
    }
    val rows = if (done) earRows(s, points, emptyMap(), Preview.fitKind) else emptyList()
    fun curve(id: String, level: Double): Double {
        val row = rows.firstOrNull { it.id == id }
        return if (row?.fit != null) earFitAt(s, row, level) else if (step != null) best(id, atOf(level).coerceIn(0.0, 1.0)) else 0.0
    }
    fun filtersOf(id: String, boost: Double) = s.groups.first { it.id == id }.let { g ->
        val big = largestGain(g)
        g.filters.filter { it.enabled }.map { it.copy(gainDb = if (big != 0.0) it.gainDb * boost / big else 0.0) }
    }

    fun end() {
        if (run.isEmpty()) return
        run = emptyList()
        hold = false
        graph.sound.boostOverride.value = null
        graph.player.setLoop(null)
        // back to how it was, and never louder than before
        val was = startVol
        if (was != null && graph.sound.now.playerVolumeDb > was) graph.sound.update { it.copy(playerVolumeDb = was) }
        startVol = null
    }
    val endNow by rememberUpdatedState(::end)
    DisposableEffect(Unit) { onDispose { endNow() } }
    BackHandler(step != null) { end() }
    // another song, or a group that went away, ends it
    LaunchedEffect(cur?.id, groups.map { it.id }) {
        val st = run.lastOrNull()
        if (st != null && (cur?.id != songId || st.ids.any { id -> groups.none { it.id == id } })) end()
    }

    // ----- the sound -----
    val sound: Pair<Double, Map<String, Double>>? = if (step == null) null else {
        val none = step.ids.associateWith { 0.0 }
        when {
            side == "loud" -> loud to none
            q == null -> quiet to if (side == "off") none else step.ids.associateWith { curve(it, quiet) }
            else -> {
                val (mine, other) = if (side == "A") step.a to step.b else step.b to step.a
                fun size(b: Double) = louderByDb(filtersOf(q.group, b), SR)
                // the louder of the two comes down, or it would win for being louder
                (levelOf(q.at) + min(0.0, size(other) - size(mine))) to (step.ids.associateWith { best(it, q.at) } + (q.group to mine))
            }
        }
    }
    LaunchedEffect(sound, s.volumeEqEnabled) {
        if (sound != null && s.volumeEqEnabled) {
            graph.sound.boostOverride.value = sound.second
            graph.sound.update { atPlayerLevel(it, graph.sound.live.value, sound.first) }
        }
    }
    // the same few seconds for every version: the next one starts when they start again
    LaunchedEffect(position.timeSec) {
        val t = position.timeSec
        if (step != null && player.loop != null && t < last - 0.5 && !hold) {
            turn = (turn + 1) % turns.size
            side = turns[turn]
        }
        last = t
    }
    val shown = if (side == "loud") loud else levelOf(q?.at ?: 1.0)
    val part = player.loop?.let { ((position.timeSec - it.startSec) / (it.endSec - it.startSec)).coerceIn(0.0, 1.0) } ?: 0.0

    fun restart(first: List<String>) { turn = 0; side = first[0]; hold = false }
    fun ask(guesses: Map<String, List<Guess>>, n: Int, ids: List<String>) {
        val plan = comparePlan(ids)
        var a = 0.0
        var b = 0.0
        plan.getOrNull(n)?.let {
            val v = compareVersions(guesses.getValue(it.group), it.at)
            a = v.a
            b = v.b
            if (Math.random() < 0.5) a = b.also { b = a }
        }
        run = run + Step(ids, guesses, a, b, n)
        restart(if (n >= plan.size) listOf("on") else listOf("loud"))
    }
    fun start() {
        if (cur == null || groups.isEmpty() || !possible) return
        saved = null; run = emptyList(); scales = emptyMap()
        startVol = s.playerVolumeDb
        songId = cur.id
        val at = atLevel(s, now.track, quiet).groups
        val from = max(0.0, position.timeSec)
        val end = min(cur.durationSec.takeIf { it > 0 } ?: (from + PART_S), from + PART_S)
        graph.player.setLoop(if (end - from >= 1.5) Loop(from, end) else Loop(max(0.0, end - PART_S), end))
        ask(groups.associate { g -> g.id to compareFirstGuesses(at.firstOrNull { it.id == g.id }?.boostDb ?: 0.0, largestGain(g)) }, 0, groups.map { it.id })
        if (!player.playing) graph.player.toggle()
    }
    fun answer(x: Answer) {
        if (step == null || q == null) return
        ask(step.guesses + (q.group to compareNarrow(step.guesses.getValue(q.group), q.at, step.a, step.b, x)), step.n + 1, step.ids)
    }
    fun press(x: String) {
        when (x) {
            "A" -> answer(Answer.A)
            "B" -> answer(Answer.B)
            else -> { side = x; hold = true; turn = max(0, turns.indexOf(x)) }
        }
    }

    OffNote(graph, now)
    val kept = saved
    when {
        kept != null -> {
            EarCard(graph, now, kept, chart = true)
            SoftButton(onClick = { saved = null }) { Text("Compare again") }
        }
        step == null -> {
            Text("Plays loud, then two quiet versions. Pick the closer one.", Modifier.padding(horizontal = 16.dp, vertical = 8.dp), style = Hint)
            Card {
                Block {
                    LevelPick(now, "Quiet volume", quiet, lo, chartRange(s).second, loud - GAP) { quietAt = it }
                    LevelPick(now, "Loud volume", loud, lo, chartRange(s).second, hi) { quietAt = min(quiet, it - GAP); loudAt = it }
                    if (!possible) Note("Turn up the phone volume.")
                    if (groups.isEmpty()) Note("Nothing to tune: turn on a filter that is not 0\u00a0dB.")
                    Button(enabled = cur != null && s.volumeEqEnabled && groups.isNotEmpty() && possible, onClick = ::start) { Text("Play, up to ${now.scale.text(loud)}") }
                    if (cur == null) Text("Play a song first", style = Hint)
                }
            }
        }
        else -> Card {
            Block {
                fun nameOf(id: String) = s.groups.firstOrNull { it.id == id }?.name ?: id
                Text(if (q != null) "Which ${nameOf(q.group).lowercase()} is closer to Loud?" else "Your sound", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                if (!done) Row(Modifier.semantics { contentDescription = "Question ${step.n + 1} of ${asked.size}" }, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                    repeat(asked.size) { Dot(if (it < step.n) Dreepy.text else Dreepy.textOff.copy(alpha = .5f), 6.dp) }
                }
                val tiles = if (done) listOf(Triple("loud", "Loud", loud), Triple("off", "Off", quiet), Triple("on", "On", quiet))
                else listOf(Triple("loud", "Loud", loud), Triple("A", "A", levelOf(q?.at ?: 1.0)), Triple("B", "B", levelOf(q?.at ?: 1.0)))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for ((id, name, level) in tiles) {
                        val lit = side == id && player.playing
                        Column(
                            Modifier.weight(1f).height(84.dp).clip(RoundedCornerShape(12.dp)).background(if (lit) Dreepy.primary else Dreepy.bg3)
                                .clickable(role = Role.Button) { press(id) }
                                // how far this part of the song is
                                .drawWithContent {
                                    drawContent()
                                    val h = 4.dp.toPx()
                                    if (side == id) drawRect(Color.White.copy(alpha = .8f), Offset(0f, size.height - h), Size(size.width * if (hold) 1f else part.toFloat(), h))
                                },
                            horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
                        ) {
                            Text(name, style = MaterialTheme.typography.titleLarge)
                            Text(now.scale.text(level), style = MaterialTheme.typography.bodySmall, color = if (lit) Dreepy.primaryText else Dreepy.text2)
                        }
                    }
                }
                if (done) for (id in step.ids) {
                    val g: VolumeGroup = s.groups.firstOrNull { it.id == id } ?: continue
                    val big = largestGain(g)
                    val most = min(20.0, max(8.0, 2 * abs(big))) * sign(big)
                    val v = best(id, 1.0)
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Dot(groupColor(s.groups.indexOfFirst { it.id == id }))
                        Text(g.name, Modifier.widthIn(max = 96.dp), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        ValueSlider("${g.name} boost", v, min(0.0, most)..max(0.0, most), { x ->
                            val base = compareBestAt(step.guesses.getValue(id), 1.0).mean
                            if (abs(base) > 0.01) scales = scales + (id to x / base)
                            side = "on"; hold = true
                        }, Modifier.weight(1f), text = "${sgn(v)}\u00a0dB")
                    }
                }
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (done) {
                        Button(enabled = rows.any { it.sendable }, onClick = {
                            val r = EarResult(
                                "e" + System.currentTimeMillis().toString(36), null, System.currentTimeMillis().toDouble(), songLabel(player),
                                groups.associate { it.id to it.name }, points,
                            )
                            end()
                            saveResult(graph, r)
                            useResult(graph, r)
                            saved = r
                        }) { Text("Use this sound") }
                        SoftButton(onClick = { confirm(Confirm("Start over?", "Your answers are not saved.", "Start over", ::start)) }) { Text("Start over") }
                    } else SoftButton(onClick = { answer(Answer.SAME) }) { Text("Can’t tell") }
                    if (run.size > 1) TextButton(onClick = { run = run.dropLast(1); scales = emptyMap(); restart(listOf("loud")) }) { Text("Back") }
                    if (!player.playing) SoftButton(onClick = { graph.player.toggle() }) { Text("Play") }
                    if (hold && !done) TextButton(onClick = { hold = false }) { Text("Cycle") }
                    TextButton(onClick = ::end) { Text("Stop") }
                }
                Segments(listOf("detailed" to "Detailed", "simple" to "Simple"), EarGraph.kind, { EarGraph.kind = it })
                if (EarGraph.kind == "simple") {
                    BoostNumbers(now, shown, "Volume now", override = step.ids.associateWith { curve(it, shown) }, secret = !done)
                    SimpleGraph(now, step, shown, done, ::curve, { id, level -> best(id, atOf(level).coerceIn(0.0, 1.0)) }, { id, level -> compareBestAt(step.guesses.getValue(id), atOf(level).coerceIn(0.0, 1.0)).sd })
                } else {
                    BoostNumbers(now, shown, "Volume now", override = step.ids.associateWith { curve(it, shown) }, secret = !done)
                    val flat = flatAtDb(s)
                    val dots = if (done) points.filter { it.levelDb < flat }.flatMap { p -> p.boosts.map { BoostDot(p.levelDb, it.key, it.value) } } else emptyList()
                    BoostPlot(s, now.track, shown, ear = EarView(dots, step.ids, ::curve, blind = true), height = 200.dp, names = true)
                }
            }
        }
    }
}

private object EarGraph { var kind by mutableStateOf("simple") }

/** Each curve with how unsure it still is around it. */
@Composable
private fun SimpleGraph(
    now: Now, step: Step, shown: Double, done: Boolean,
    curve: (String, Double) -> Double, best: (String, Double) -> Double, sd: (String, Double) -> Double,
) {
    val measure = rememberTextMeasurer()
    val s = now.s
    val n = 30
    val levels = (0..n).map { now.scale.db(100.0 * it / n) }
    val lines = step.ids.map { id ->
        id to levels.map { l ->
            val m = if (done) curve(id, l) else best(id, l)
            val u = if (done) 0.0 else sd(id, l)
            Triple(m - u, m, m + u)
        }
    }
    val yr = dbScale(lines.flatMap { l -> l.second.map { it.second } }) // the boosts set the scale, not how unsure they are
    val axis = AxisStyle
    val rule = Dreepy.text2
    Canvas(Modifier.fillMaxWidth().height(220.dp).semantics { contentDescription = "Boost by volume" }) {
        val left = 34.dp.toPx()
        val top = 18.dp.toPx()
        val w = size.width - left - 14.dp.toPx()
        val h = size.height - top - 24.dp.toPx()
        fun x(p: Double) = left + (p / 100).toFloat() * w
        fun y(v: Double) = top + ((yr.top - v.coerceIn(yr.low, yr.top)) / (yr.top - yr.low)).toFloat() * h
        var v = yr.low
        while (v <= yr.top + 1e-6) {
            drawLine(GridColor, Offset(left, y(v)), Offset(left + w, y(v)))
            label(measure, dbTick(v), left - 6.dp.toPx(), y(v) + 4.dp.toPx(), Anchor.END, axis)
            v += yr.step
        }
        for (p in listOf(0, 50, 100)) label(measure, "$p%", min(x(p.toDouble()), size.width - 14.dp.toPx()), top + h + 17.dp.toPx(), style = axis)
        val px = x(now.scale.pct(shown).coerceIn(0.0, 100.0))
        drawLine(rule, Offset(px, top), Offset(px, top + h))
        val xs = (0..n).map { x(100.0 * it / n) }
        for ((id, ys) in lines) {
            val color = groupColor(s.groups.indexOfFirst { it.id == id })
            drawPath(band(xs, ys.map { y(it.third) }, ys.map { y(it.first) }), color, alpha = 0.18f)
            drawPath(polyline(xs, ys.map { y(it.second) }), color, style = Stroke(2.dp.toPx()))
        }
    }
}
