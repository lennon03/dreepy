package app.dreepy.player.ui.sound

import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.ui.semantics.Role
import app.dreepy.player.ui.common.KIT_CORNER
import app.dreepy.player.ui.common.IconBtn
import app.dreepy.player.ui.common.Ic
import app.dreepy.player.ui.common.Pick
import app.dreepy.player.ui.common.Segments
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.core.EarPoint
import app.dreepy.core.EarResult
import app.dreepy.core.VolumeGroup
import app.dreepy.core.earFitAt
import app.dreepy.core.earGroups
import app.dreepy.core.earRows
import app.dreepy.core.widestGap
import app.dreepy.player.AppGraph
import app.dreepy.player.playback.Loop
import app.dreepy.player.playback.PlayerState
import app.dreepy.player.ui.theme.Dreepy
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import androidx.compose.ui.semantics.stateDescription

private const val MAX_DOTS = 20
private const val NEXT_GAP_DB = 10.0

/** Set by ear, by plot or by comparing. */
@Composable
fun EarPage(graph: AppGraph, go: (Page) -> Unit) {
    var way by remember { mutableStateOf(EarWay) }
    Segments(listOf("plot" to "Plot", "compare" to "Compare"), way, { way = it; EarWay = it }, Modifier.padding(vertical = 8.dp))
    if (way == "compare") EarCompare(graph) else EarPlot(graph, go)
}

internal var EarWay = "plot"

/** The groups that can be tuned: the ones with an enabled filter that does something. */
fun tunable(now: Now): List<VolumeGroup> {
    val ids = earGroups(now.s).toSet()
    return now.s.groups.filter { it.id in ids }
}

private fun same(a: Double, b: Double) = abs(a - b) < 0.5

/**
 * Pick a volume, set each group's boost there, plot it, and do the same at other volumes; a curve is fitted through the dots.
 * The flow is open only while this page shows: leaving it keeps the draft, lifts the override and the loop.
 */
@Composable
private fun EarPlot(graph: AppGraph, go: (Page) -> Unit) {
    val now = rememberNow(graph)
    val player by graph.player.state.collectAsStateWithLifecycle()
    var active by remember { mutableStateOf(false) }
    var startVol by remember { mutableStateOf<Double?>(null) }
    val draft = EarSession.draft
    val cur = player.current

    fun end() {
        graph.sound.boostOverride.value = null
        if (active) graph.player.setLoop(null)
        val was = startVol
        if (was != null && graph.sound.now.playerVolumeDb > was) graph.sound.update { it.copy(playerVolumeDb = was) }
        active = false
        startVol = null
    }
    val endNow by rememberUpdatedState(::end)
    DisposableEffect(Unit) { onDispose { endNow() } }
    BackHandler(active) { end() } // Back is "Stop for now" first: the draft is kept
    fun open() {
        startVol = graph.sound.now.playerVolumeDb
        active = true
    }
    // a result opened with Edit starts by itself; a dropped draft closes the flow
    LaunchedEffect(draft?.resume, draft == null) {
        val d = EarSession.draft
        if (d == null) {
            if (active) end()
        } else if (d.resume) {
            EarSession.draft = d.copy(resume = false, songId = cur?.id, song = now.s.earResults.firstOrNull { it.id == d.editing }?.song?.ifEmpty { null } ?: songLabel(player))
            if (!active) open()
        }
    }

    val s = now.s
    val saved = draft?.editing?.let { id -> s.earResults.firstOrNull { it.id == id } }
    val activeResult = s.earResults.firstOrNull { it.id == EarSession.activeId }
    val changed = saved != null && draft != null && draft.plotted != saved.points

    if (s.earResults.isNotEmpty() || active) ResultPicker(graph, now, active, draft, activeResult, changed, ::end) {
        if (cur != null && s.volumeEqEnabled) { EarSession.draft = newDraft(graph, player, now); open() }
    }
    if (!active || draft == null) {
        if (draft != null || activeResult == null) Text("Set bass and treble by ear at a few volumes.", Modifier.padding(horizontal = 16.dp, vertical = 8.dp), style = Hint)
        if (cur == null && activeResult == null) Note("Play a song first.", modifier = Modifier.padding(horizontal = 16.dp))
        OffNote(graph, now)
        when {
            draft != null -> Card {
                Block {
                    Text("Unfinished${if (draft.song.isEmpty()) "" else ": ${draft.song}"}, ${draft.plotted.size} ${if (draft.plotted.size == 1) "dot" else "dots"}")
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(enabled = cur != null && s.volumeEqEnabled, onClick = {
                            val d = EarSession.draft ?: return@Button
                            if (cur != null) {
                                EarSession.draft = d.copy(songId = d.songId ?: cur.id, song = d.song.ifEmpty { songLabel(player) })
                                if (d.loop != null && d.songId == cur.id) graph.player.setLoop(d.loop)
                                open()
                            }
                        }) { Text("Continue editing") }
                        val confirm = LocalConfirm.current
                        SoftButton(onClick = {
                            val again = saved != null
                            confirm(Confirm(
                                if (again) "Discard changes" else "Start over",
                                if (again) "The saved dots stay." else "Its dots are not saved.",
                                if (again) "Discard" else "Start over",
                            ) { EarSession.draft = null })
                        }) { Text(if (saved != null) "Discard changes" else "Start over") }
                    }
                }
            }
            activeResult != null -> EarCard(graph, now, activeResult, chart = true, onEdit = { loadResult(graph, activeResult) })
            else -> Button(enabled = cur != null && s.volumeEqEnabled, onClick = { EarSession.draft = newDraft(graph, player, now); open() }) { Text("Start Set by ear") }
        }
    } else EarFlow(graph, now, player, draft, saved, go, ::end)
}

private fun newDraft(graph: AppGraph, player: PlayerState, now: Now): EarDraft {
    // the markers are asked for once: they stay
    val measured = now.s.markers.map { it.db } != DEFAULT_MARKERS.map { it.db }
    return EarDraft(player.current?.id, songLabel(player), step = if (measured) "map" else "markers")
}

@Composable
fun OffNote(graph: AppGraph, now: Now) {
    if (now.s.volumeEqEnabled) return
    Row(verticalAlignment = Alignment.CenterVertically) {
        Note("Volume boost is off.", modifier = Modifier.padding(end = 8.dp))
        TextButton(onClick = { graph.sound.update { it.copy(volumeEqEnabled = true) } }) { Text("Switch on") }
    }
}

/** The saved results: one to pick, the rest behind "More". */
@Composable
private fun ResultPicker(
    graph: AppGraph, now: Now, active: Boolean, draft: EarDraft?, activeResult: EarResult?, changed: Boolean,
    end: () -> Unit, startNew: () -> Unit,
) {
    val s = now.s
    val confirm = LocalConfirm.current
    var renaming by remember { mutableStateOf(false) }
    // runs `go` at once, or after asking when the draft has dots that are not saved
    fun guard(go: () -> Unit) {
        val d = EarSession.draft
        if (d != null && d.plotted.isNotEmpty() && (d.editing == null || changed)) confirm(Confirm("Leave unsaved?", "Its dots are not saved.", "Leave", go)) else go()
    }
    fun drop() { EarSession.draft = null; end() }
    Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        if (active && draft != null) Segments(listOf("markers" to "Markers", "map" to "Map"), draft.step, { EarSession.draft = draft.copy(step = it) }, Modifier.width(170.dp))
        Box(Modifier.weight(1f))
        if (s.earResults.isNotEmpty()) {
            Pick(
                "Saved results",
                s.earResults.map { it.id to earLabel(it) }.let { list -> if (activeResult != null) list else listOf<Pair<String, String>>("" to if (draft != null) "New" else "Saved results") + list },
                activeResult?.id ?: "",
                { id -> if (id.isNotEmpty()) guard { drop(); EarSession.activeId = id } },
                extra = listOfNotNull(
                    "New" to { guard { drop(); EarSession.activeId = null; startNew() } },
                    activeResult?.let { "Rename" to { renaming = true } },
                    activeResult?.takeIf { s.earResults.size < MAX_RESULTS }?.let { r ->
                        "Duplicate" to {
                            val copy = r.copy(id = "e" + System.currentTimeMillis().toString(36), name = "${earLabel(r)} copy".take(100), at = System.currentTimeMillis().toDouble())
                            graph.sound.update { it.copy(earResults = listOf(copy) + it.earResults) }
                            guard { drop(); EarSession.activeId = copy.id }
                        }
                    },
                    activeResult?.let { r ->
                        "Delete" to {
                            confirm(Confirm("Delete result", "Delete “${earLabel(r)}”? The current sound stays.", "Delete") {
                                graph.sound.update { it.copy(earResults = it.earResults.filter { x -> x.id != r.id }) }
                                EarSession.activeId = null
                                drop()
                            })
                        }
                    },
                ),
            )
        }
    }
    if (renaming && activeResult != null) NameDialog("Result name", activeResult.name.orEmpty(), { renaming = false }) { name ->
        graph.sound.update { st -> st.copy(earResults = st.earResults.map { if (it.id == activeResult.id) it.copy(name = name) else it }) }
    }
}

/** The slider over the volume the player can reach, with the markers to jump to. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun LevelPick(now: Now, label: String, value: Double, min: Double, max: Double, limit: Double, onChange: (Double) -> Unit) {
    Text("$label ${now.scale.text(value)}", style = MaterialTheme.typography.bodyMedium)
    ValueSlider(label, value, min..max(min, max), { onChange(min(it, limit).roundToInt().toDouble()) }, showText = false)
    MarkChips(marksOf(now.s.markers).filter { m -> m.db in (min - 0.05)..(limit + 0.05) }) { onChange(it.db) }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun EarFlow(graph: AppGraph, now: Now, player: PlayerState, draft: EarDraft, saved: EarResult?, go: (Page) -> Unit, end: () -> Unit) {
    val s = now.s
    val cur = player.current
    val lvl = now.live.levelDb
    val at = Math.round(lvl * 10) / 10.0
    val groups = tunable(now)
    val list = marksOf(s.markers)
    val rows = remember(s.slim(), draft.plotted, Preview.fitKind) {
        if (draft.plotted.isEmpty()) emptyList() else earRows(s, draft.plotted, emptyMap(), Preview.fitKind)
    }
    // the boost in use at a level, by group
    val inUse = remember(s.slim(), now.track) {
        val known = HashMap<Double, Map<String, Double>>()
        val on = s.copy(volumeEqEnabled = true)
        ;{ level: Double -> known.getOrPut(level) { atLevel(on, now.track, level).groups.associate { it.id to it.boostDb } } }
    }
    fun curve(id: String, level: Double): Double {
        val row = rows.firstOrNull { it.id == id }
        return if (row?.fit != null) earFitAt(s, row, level) else inUse(level)[id] ?: 0.0
    }
    val dot = draft.plotted.firstOrNull { same(it.levelDb, at) }
    val touched = draft.touched?.takeIf { same(it.levelDb, at) }?.boosts
    val sound = groups.associate { g -> g.id to (touched?.get(g.id) ?: dot?.boosts?.get(g.id) ?: (Math.round(curve(g.id, lvl) * 10) / 10.0)) }
    var bare by remember { mutableStateOf(false) } // "No boost" is held
    var back by remember { mutableStateOf<Double?>(null) } // the player volume to go back to after "Turn up to"
    var graphView by remember { mutableStateOf("volume") }
    val override = if (bare) groups.associate { it.id to 0.0 } else sound
    LaunchedEffect(override) { graph.sound.boostOverride.value = override }
    // the loop that is set belongs to the draft
    LaunchedEffect(player.loop) {
        val d = EarSession.draft
        if (d != null && player.loop != null && cur?.id == d.songId && d.loop != player.loop) EarSession.draft = d.copy(loop = player.loop)
    }

    val reach = reachDb(s, now.live)
    val (lo, hi) = chartRange(s)
    val scale = if (draft.step == "markers") Pair(kotlin.math.floor(lo) - 10, max(hi, reach.second)) else Pair(lo, hi)
    // the loud volume to compare with: the loudest marker but one (the loudest is a limit)
    val loud = min((if (list.size > 2) list.dropLast(1) else list).lastOrNull()?.db ?: hi, reach.second)
    fun goLevel(db: Double) { back = null; graph.sound.update { atPlayerLevel(it, graph.sound.live.value, db) } }
    fun turn(db: Double) = if (db > lvl) "Turn up to ${now.scale.text(db)}" else "Turn down to ${now.scale.text(db)}"

    fun setBoost(id: String, v: Double) {
        val d = EarSession.draft ?: return
        EarSession.draft = d.copy(touched = Touched(at, sound + (id to v)))
    }
    val moved = touched != null && (dot == null || groups.any { touched[it.id] != dot.boosts[it.id] })
    fun plotted(d: EarDraft): EarDraft {
        val mk = list.firstOrNull { same(it.db, at) }
        val p = EarPoint(at, mk?.id, mk?.name ?: now.scale.text(at), dot?.boosts.orEmpty() + sound)
        return d.copy(plotted = (d.plotted.filter { it.levelDb != dot?.levelDb } + p).sortedBy { it.levelDb }, touched = null)
    }
    val count = draft.plotted.size + if (moved && dot == null) 1 else 0
    val missing = when {
        count < 2 -> if (count == 1) "1 more dot" else "2 dots needed"
        rows.any { it.sendable } || moved -> ""
        else -> "A dot below ${now.scale.text(hi)} is needed"
    }
    fun use() {
        var d = EarSession.draft ?: return
        if (moved) d = plotted(d) // what is heard now is part of it
        val names = saved?.names.orEmpty() + groups.associate { it.id to it.name }
        val r = EarResult(
            saved?.id ?: ("e" + System.currentTimeMillis().toString(36)), saved?.name, System.currentTimeMillis().toDouble(),
            d.song.ifEmpty { songLabel(player) }, names, d.plotted,
        )
        saveResult(graph, r)
        EarSession.draft = null
        end()
        useResult(graph, r)
    }

    Card {
        Block {
            LevelPick(now, "Volume", lvl, scale.first, scale.second, reach.second, ::goLevel)
            if (reach.second < scale.second - 0.5 && lvl > reach.second - 1) Text("Turn up the phone volume to go louder.", style = Hint)
            OffNote(graph, now)
            if (cur != null && cur.trackGainDb == null) Note("This song could not be measured. Pick another one.")
            if (groups.isEmpty()) Note("Nothing to tune: turn on a filter that is not 0\u00a0dB.")

            if (draft.step == "markers") {
                Text(if (player.playing) "Set the volume to fit each name, then press Set." else "Play the song, set the volume to fit each name, then press Set.")
                for (m in list) {
                    val (a, b) = markerBounds(s.markers, m.id)
                    val why = if (at < a) "Must be louder than ${list.getOrNull(list.size - 2)?.name}" else if (at > b) "Must be quieter than ${list.lastOrNull()?.name}" else ""
                    Row(Modifier.heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Dot(markColor(m))
                        Text(m.name, Modifier.weight(1f), color = markColor(m), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(now.scale.text(m.db), style = MaterialTheme.typography.bodySmall)
                        if (why.isNotEmpty()) Text(why, Modifier.width(96.dp), style = Hint)
                        else SoftButton(enabled = player.playing && m.db != at, onClick = {
                            graph.sound.update { st -> st.copy(markers = st.markers.map { if (it.id == m.id) it.copy(db = at) else it }) }
                        }) { Text("Set to ${now.scale.text(at)}") }
                    }
                }
                PlayButtons(graph, player)
                TextButton(onClick = { go(Page.LOUDNESS) }) { Text("All markers") }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(enabled = groups.isNotEmpty(), onClick = { EarSession.draft = draft.copy(step = "map") }) { Text("Next: map the sound") }
                    SoftButton(onClick = end) { Text("Stop for now") }
                }
            } else {
                for (g in groups) BoostSlider(s.groups.indexOfFirst { it.id == g.id }, g, sound[g.id] ?: 0.0, ::setBoost)
                Button(
                    enabled = !(dot != null && !moved) && !(dot == null && draft.plotted.size >= MAX_DOTS),
                    onClick = { EarSession.draft = plotted(draft) },
                    modifier = Modifier.fillMaxWidth(),
                ) { Text(if (dot != null && !moved) "Plotted" else "Plot values") }
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    HoldChip("Hold: no boost", bare) { bare = it }
                    if (back != null) SoftButton(onClick = {
                        back?.let { v -> graph.sound.update { it.copy(playerVolumeDb = min(v, it.playerVolumeDb)) } }
                        back = null
                    }) { Text("Turn back down") }
                    else if (loud - lvl >= 1) SoftButton(onClick = {
                        val was = s.playerVolumeDb
                        goLevel(loud)
                        back = was
                    }) { Text(turn(loud)) }
                }
                PlayButtons(graph, player)
                Segments(listOf("volume" to "Volume change", "response" to "Frequency response"), graphView, { graphView = it })
                // where the second or third dot would help most: in the widest gap, at a marker when one is near
                val next = remember(draft.plotted, lo, hi, list, reach) {
                    val dots = draft.plotted.map { it.levelDb }
                    if (dots.isEmpty() || dots.size > 2) null else widestGap(dots, lo, hi, NEXT_GAP_DB)?.let { mid ->
                        val mk = list.filter { m -> abs(m.db - mid) <= 4 && dots.all { abs(it - m.db) > 3 } }.minByOrNull { abs(it.db - mid) }
                        val l = min(mk?.db ?: mid.roundToInt().toDouble(), kotlin.math.floor(reach.second))
                        l.takeIf { dots.all { abs(it - l) > 3 } }
                    }
                }
                if (next != null && abs(next - lvl) >= 1) Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Next dot", style = Hint)
                    TextButton(onClick = { goLevel(next) }) { Text(turn(next)) }
                }
                BoostNumbers(now, lvl, "Volume now", override = override)
                if (graphView == "volume") {
                    fun dots(points: List<EarPoint>) = points.flatMap { p -> p.boosts.filterKeys { k -> groups.any { it.id == k } }.map { BoostDot(p.levelDb, it.key, it.value) } }
                    val open = draft.touched?.takeIf { touched == null }
                    val view = EarView(
                        dots(draft.plotted), groups.map { it.id }, ::curve,
                        rings = open?.boosts?.map { BoostDot(open.levelDb, it.key, it.value) }.orEmpty(),
                        next = next,
                        onDrag = { level, id, v ->
                            val d = EarSession.draft
                            if (d != null) {
                                val (a, b) = boostRange(s.groups.first { it.id == id })
                                EarSession.draft = d.copy(
                                    plotted = d.plotted.map { if (it.levelDb == level) it.copy(boosts = it.boosts + (id to v.coerceIn(a - 6, b + 6))) else it },
                                    touched = d.touched?.takeIf { it.levelDb != level },
                                )
                            }
                        },
                    )
                    BoostPlot(s, now.track, lvl, ear = view, override = override, height = 220.dp)
                } else ResponsePlot(s, now.track, lvl, override = override)
                if (draft.plotted.isNotEmpty()) DotTable(now, draft, groups, lvl, reach.second, ::goLevel)
                var filters by remember { mutableStateOf(false) }
                Row(
                    Modifier.fillMaxWidth().clickable(role = Role.Button) { filters = !filters }.heightIn(min = 48.dp)
                        .semantics { stateDescription = if (filters) "Shown" else "Hidden" },
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("Filters", Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, color = Dreepy.text2)
                    Chevron(filters)
                }
                if (filters) GroupList(graph, now, byEar = true)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), itemVerticalAlignment = Alignment.CenterVertically) {
                    Button(enabled = missing.isEmpty(), onClick = ::use) { Text("Use this sound") }
                    SoftButton(onClick = end) { Text("Stop for now") }
                    if (missing.isNotEmpty()) Text(missing, style = Hint)
                }
            }
        }
    }
}

fun boostRange(g: VolumeGroup): Pair<Double, Double> {
    val big = max(0.0, g.filters.maxOfOrNull { abs(it.gainDb) } ?: 0.0)
    val ext = max(6.0, big * 2)
    return if (largestGain(g) < 0) Pair(-ext, min(3.0, ext / 4)) else Pair(max(-3.0, -ext / 4), ext)
}

@Composable
private fun BoostSlider(index: Int, g: VolumeGroup, v: Double, set: (String, Double) -> Unit) {
    val (lo, hi) = boostRange(g)
    Column {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Dot(groupColor(index))
            Text(g.name, Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
            NumberField(v, (lo - 6)..(hi + 6), 0.1, { set(g.id, it) }, "${g.name} boost, dB", 1, unit = "dB")
        }
        ValueSlider("${g.name} boost", v, lo..hi, { set(g.id, Math.round(it * 10) / 10.0) }, showText = false)
    }
}

/** Held (finger): runs `onHeld(true)` until let go. */
@Composable
fun HoldChip(label: String, held: Boolean, onHeld: (Boolean) -> Unit) {
    val change by rememberUpdatedState(onHeld)
    DisposableEffect(Unit) { onDispose { change(false) } }
    Box(
        Modifier.minimumInteractiveComponentSize().clip(RoundedCornerShape(KIT_CORNER)).background(if (held) Dreepy.primary else Dreepy.bg3).heightIn(min = 40.dp)
            .semantics { contentDescription = label }
            .holdable(held) { change(it) }
            .padding(horizontal = 16.dp),
        contentAlignment = Alignment.Center,
    ) { Text(label, style = MaterialTheme.typography.labelLarge) }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PlayButtons(graph: AppGraph, player: PlayerState) {
    val position by graph.player.position.collectAsStateWithLifecycle()
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        if (!player.playing) SoftButton(enabled = player.current != null, onClick = { graph.player.toggle() }) { Text("Play") }
        val loop = player.loop
        SoftButton(enabled = player.current != null, onClick = {
            val cur = player.current ?: return@SoftButton
            if (loop != null) {
                graph.player.setLoop(null)
                EarSession.draft = EarSession.draft?.copy(loop = null)
            } else {
                val a = max(0.0, position.timeSec)
                val b = min(cur.durationSec.takeIf { it > 0 } ?: (a + 10), a + 10)
                if (b - a >= 1) graph.player.setLoop(Loop(a, b))
                if (!player.playing) graph.player.toggle()
            }
        }) { Text(if (loop != null) "Loop ${fixed(loop.startSec, 0)}–${fixed(loop.endSec, 0)} s" else "Loop 10 s from here") }
    }
}

@Composable
private fun DotTable(now: Now, draft: EarDraft, groups: List<VolumeGroup>, lvl: Double, limit: Double, goLevel: (Double) -> Unit) {
    val confirm = LocalConfirm.current
    Column {
        for (p in draft.plotted) {
            val here = same(lvl, p.levelDb)
            Column(Modifier.fillMaxWidth().background(if (here) Dreepy.rowCurrent else Dreepy.bg1).padding(vertical = 4.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    val t = now.scale.text(p.levelDb)
                    Text(if (p.name == t || p.name.endsWith("%")) t else "${p.name} $t", Modifier.weight(1f), style = MaterialTheme.typography.bodySmall)
                    TextButton(enabled = !here && p.levelDb <= limit + 0.5, onClick = { goLevel(p.levelDb) }) { Text(if (here) "Here" else if (p.levelDb > lvl) "Turn up" else "Turn down") }
                    IconBtn(Ic.Trash, "Remove the dot at $t", {
                        confirm(Confirm("Remove dot", "Remove the dot at $t?", "Remove") { EarSession.draft = draft.copy(plotted = draft.plotted.filter { it.levelDb != p.levelDb }) })
                    }, iconSize = 18.dp, color = Dreepy.text2)
                }
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    for (g in groups) p.boosts[g.id]?.let { Text("${g.name} ${sgn(it)}\u00a0dB", style = Hint) }
                }
            }
        }
    }
}
