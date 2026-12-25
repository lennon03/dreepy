package app.dreepy.player.playback

import app.dreepy.core.LoudnessProfile
import app.dreepy.core.TrackLevel
import app.dreepy.player.library.Library
import app.dreepy.player.library.Measurement
import app.dreepy.player.library.PlayCounting
import app.dreepy.player.library.Song
import app.dreepy.player.sound.PlayContext
import java.io.IOException
import kotlin.random.Random
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancelChildren
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.job
import kotlinx.coroutines.joinAll
import kotlinx.coroutines.launch

/**
 * The player's rules (web/core/store.svelte.ts `Player`), apart from Android: the queue, loading with the gain a song keeps while it
 * plays, the transport, restoring, measuring ahead and counting plays. Everything runs on the main thread. Nothing here ever starts
 * playback by itself.
 */
class PlayerCore(
    private val scope: CoroutineScope,
    private val library: Library,
    private val sound: SoundPort,
    private val rules: Rules,
    private val deck: Deck,
    private val analysis: Analysis,
    private val focus: Focus,
    private val now: () -> Long = System::currentTimeMillis,
    random: Random = Random.Default,
    private val privacy: StateFlow<LibraryModeState> = MutableStateFlow(LibraryModeState()),
) : Player, EngineListener {
    private val queue = QueueModel<Song>(random)
    private val stateFlow = MutableStateFlow(PlayerState())
    private val positionFlow = MutableStateFlow(Position())
    private val historyFlow = MutableStateFlow(emptyList<Song>())
    override val state: StateFlow<PlayerState> = stateFlow
    override val position: StateFlow<Position> = positionFlow
    override val history: StateFlow<List<Song>> = historyFlow
    private val measureFlow = MutableStateFlow(MeasureStatus())
    override val measureStatus: StateFlow<MeasureStatus> = measureFlow
    private var allJob: Job? = null

    private var token = 0
    /** Every load and every song made ready gets its own. */
    private var tokens = 0
    /** The song made ready to follow the one playing without a gap. */
    private var plan: Plan? = null
    private var planJob: Job? = null
    private var planning: Long? = null

    private class Plan(val index: Int, val songId: Long, val token: Int, val frozen: Frozen, val context: PlayContext)

    /** The song the deck has loaded (or is loading with a set gain). */
    private var loadedId: Long? = null
    private var loadJob: Job? = null
    private var frozen: Frozen? = null
    private var profile: LoudnessProfile? = null
    private var wantsPlay = false
    private var resumeAt = 0.0
    private var resumeOnGain = false
    private var fails = 0
    private var saved: SavedPlayback? = null
    private var listen: PlayCounting.Listen? = null
    private val tried = mutableSetOf<String>()
    private var measureJob: Job? = null
    private var lastHistoryId: Long? = null
    /** The song that was playing when the history was cleared: it joins when another takes its place. */
    private var clearedCurrent: Song? = null

    /** True when the song goes to an output of the `outputs` provider (a USB DAC), not the phone's own. */
    var external = false
        private set

    init {
        deck.listener = this
        scope.launch {
            library.songs.collect { songs ->
                val byId = songs.associateBy { it.id }
                queue.refresh { byId[it.id] ?: it }
                restoreInto(byId)
                publish()
                countMissing()
                measureAhead()
            }
        }
        scope.launch {
            privacy.map { it.blocked }.distinctUntilChanged().collect { blocked ->
                if (!blocked) stateFlow.update { if (it.error == LibraryMode.NOTICE) it.copy(error = null) else it }
                else if (stateFlow.value.playing || wantsPlay) {
                    pause()
                    stateFlow.update { it.copy(error = LibraryMode.NOTICE) }
                }
            }
        }
        scope.launch { sound.spatialMode.drop(1).collect(::spatialModeChanged) }
        scope.launch {
            combine(sound.lab, sound.convolution, ::Pair).drop(1).collect {
                publishContext()
                planNext()
            }
        }
    }

    private fun newToken(): Int {
        token = ++tokens
        forgetPlan()
        return token
    }

    // ---------- restore ----------

    /** The stored queue comes back, paused, once the library has its songs. */
    fun restore(from: SavedPlayback) {
        if (queue.items.isNotEmpty()) return
        saved = from
        restoreInto(library.songs.value.associateBy { it.id })
        publish()
    }

    private fun restoreInto(byId: Map<Long, Song>) {
        val s = saved ?: return
        if (byId.isEmpty()) return
        saved = null
        if (queue.items.isNotEmpty()) return
        queue.shuffle = s.shuffle
        queue.repeat = s.repeat
        val songs = s.ids.mapNotNull(byId::get)
        val at = songs.indexOfFirst { it.id == s.ids.getOrNull(s.index) }
        if (songs.isEmpty() || at < 0) return
        queue.set(songs, at)
        resumeAt = s.timeSec
        positionFlow.value = Position(s.timeSec, songs[at].durationSec)
        stateFlow.update { it.copy(loop = s.loop) }
    }

    /** What to keep over a restart; null while the test song plays or nothing was restored yet. */
    fun snapshot(): SavedPlayback? {
        if (stateFlow.value.testing || saved != null) return null
        return SavedPlayback(
            queue.items.map { it.id }, queue.index, positionFlow.value.timeSec, queue.shuffle, queue.repeat, stateFlow.value.loop,
        )
    }

    // ---------- the queue ----------

    override fun play(songs: List<Song>, startIndex: Int) {
        if (songs.isEmpty()) return
        saved = null
        queue.set(songs, startIndex)
        fails = 0
        load(queue.index, true)
    }

    override fun playNext(songs: List<Song>) = insert(songs, queue::playNext)
    override fun addToQueue(songs: List<Song>) = insert(songs, queue::add)

    private fun insert(songs: List<Song>, into: (List<Song>) -> Unit) {
        if (songs.isEmpty()) return
        saved = null
        val wasEmpty = queue.index < 0
        into(songs)
        if (wasEmpty) positionFlow.value = Position(0.0, queue.current?.durationSec ?: 0.0)
        publish()
        measureAhead()
    }

    override fun removeAt(index: Int) {
        val was = stateFlow.value.playing || wantsPlay
        val changed = queue.remove(index)
        if (queue.items.isEmpty()) return clear()
        if (changed) load(queue.index, was) else publish()
    }

    override fun move(from: Int, to: Int) {
        queue.move(from, to)
        publish()
        measureAhead()
    }

    override fun clear() {
        saved = null
        newToken()
        loadJob?.cancel()
        measureJob?.cancel()
        deck.close()
        focus.abandon()
        queue.clear()
        loadedId = null
        frozen = null
        profile = null
        wantsPlay = false
        resumeAt = 0.0
        fails = 0
        external = false
        sound.setContext(PlayContext())
        positionFlow.value = Position()
        stateFlow.update {
            PlayerState(shuffle = it.shuffle, repeat = it.repeat)
        }
    }

    override fun clearHistory() {
        clearedCurrent = queue.current?.takeIf { it.id == lastHistoryId }
        historyFlow.value = emptyList()
    }

    override fun jumpTo(index: Int) {
        if (index !in queue.items.indices) return
        fails = 0
        load(index, true)
    }

    // ---------- transport ----------

    override fun toggle() {
        if (queue.current == null && !stateFlow.value.testing) return
        if (stateFlow.value.playing || wantsPlay) pause() else resume()
    }

    override fun resume() {
        if (stateFlow.value.testing) stopTestSong()
        val song = queue.current ?: return
        resumeOnGain = false
        if (loadedId != song.id) {
            if (loadJob?.isActive == true && loadedId == null) wantsPlay = mayPlay() else load(queue.index, true)
            return
        }
        if (!mayPlay()) return
        wantsPlay = true
        deck.play()
    }

    override fun pause() {
        resumeOnGain = false
        wantsPlay = false
        deck.pause()
        stateFlow.update { it.copy(playing = false) }
    }

    override fun next() = advance(auto = false, skipping = false)

    override fun prev() {
        if (queue.current == null) return
        if (positionFlow.value.timeSec > 3) return seek(0.0)
        val target = queue.previous() ?: return seek(0.0)
        load(target, true)
    }

    override fun seek(timeSec: Double) {
        val song = queue.current ?: return
        if (stateFlow.value.testing || !timeSec.isFinite()) return
        val duration = positionFlow.value.durationSec.takeIf { it > 0 } ?: song.durationSec
        val t = timeSec.coerceAtLeast(0.0).let { if (duration > 0) minOf(it, duration) else it }
        positionFlow.value = Position(t, duration)
        if (loadedId != song.id) resumeAt = t else deck.seek(t)
    }

    override fun setShuffle(on: Boolean) {
        queue.shuffle = on
        publish()
    }

    override fun setRepeat(repeat: Repeat) {
        queue.repeat = repeat
        publish()
    }

    override fun setLoop(loop: Loop?) {
        val ok = loop?.takeIf { it.startSec.isFinite() && it.endSec.isFinite() && it.endSec > it.startSec }
        stateFlow.update { it.copy(loop = ok) }
        deck.setLoop(ok)
        planNext()
    }

    // ---------- the test song ----------

    override fun playTestSong() {
        if (privacy.value.blocked) {
            stateFlow.update { it.copy(error = LibraryMode.NOTICE) }
            return
        }
        pause()
        if (loadedId != null) resumeAt = positionFlow.value.timeSec
        loadJob?.cancel()
        loadedId = null
        val t = newToken()
        stateFlow.update { it.copy(testing = true, loading = true, measuring = null, pure = false, binaural = false, error = null) }
        external = false
        // the test song is made at the reference loudness, so it counts as a song with no gain to apply
        sound.setContext(PlayContext(track = TrackLevel(trackGainDb = 0.0)))
        if (!focus.request()) return stopTestSong()
        deck.load(t, LoadSpec(song = null, autoplay = true))
        deck.setLoop(null)
    }

    override fun stopTestSong() {
        if (!stateFlow.value.testing) return
        newToken()
        deck.close()
        focus.abandon()
        external = false
        stateFlow.update { it.copy(testing = false, playing = false, loading = false) }
        publishContext()
    }

    override fun reopenOutput() {
        if (stateFlow.value.testing) return stopTestSong()
        val song = queue.current ?: return
        if (loadedId != song.id && loadJob?.isActive != true) return
        if (loadedId != null) resumeAt = positionFlow.value.timeSec
        load(queue.index, false)
    }

    /** Library mode first (nothing may start on the speaker), then audio focus. Says why not. */
    private fun mayPlay(): Boolean {
        if (privacy.value.blocked) {
            stateFlow.update { it.copy(error = LibraryMode.NOTICE) }
            return false
        }
        return focus.request()
    }

    // ---------- audio focus ----------

    /** `transient`: it comes back (a call, a notification sound). */
    fun focusLost(transient: Boolean) {
        val was = stateFlow.value.playing || wantsPlay
        pause()
        resumeOnGain = transient && was
    }

    /** Only what a transient loss stopped starts again. */
    fun focusGained() {
        if (!resumeOnGain) return
        resumeOnGain = false
        resume()
    }

    // ---------- loading ----------

    private fun load(index: Int, autoplay: Boolean) {
        val queued = queue.items.getOrNull(index) ?: return
        val t = newToken()
        loadJob?.cancel()
        val at = if (index == queue.index && resumeAt > 0) resumeAt else 0.0
        resumeAt = 0.0
        queue.select(index)
        deck.close() // the old song is silent before anything changes
        loadedId = null
        frozen = null
        profile = null
        wantsPlay = autoplay && mayPlay()
        positionFlow.value = Position(at, queued.durationSec)
        stateFlow.update { it.copy(loading = true, playing = false, testing = false, measuring = null, pure = false, binaural = false) }
        publish()
        loadJob = scope.launch {
            var song: Song
            val render: String?
            var lab: LoudnessProfile? = null
            try {
                // a song listed by name only has its file read now: its gain and Atmos are known only then
                song = library.ensureRead(queued.id) ?: throw IOException("The file is gone")
                render = if (song.spatial) rules.playRender(sound.spatialMode.value) else null
                // no gain yet: nothing is loaded until the song is measured (a failure plays it at the fixed gain).
                // An Atmos song never waits for its measure.
                if (!song.spatial && song.trackGainDb == null) {
                    stateFlow.update { it.copy(measuring = 0f) }
                    val found = analysis.measure(song, null) { part -> stateFlow.update { s -> if (t == token) s.copy(measuring = part) else s } }
                    if (found != null) {
                        library.saveMeasurement(song.id, found)
                        song = song.with(found)
                    }
                }
                if (sound.lab.value != Lab.NONE && !song.spatial) {
                    stateFlow.update { it.copy(measuring = 0f) }
                    lab = analysis.labProfile(song, null)
                }
            } catch (e: SecurityException) {
                if (t == token) fail(t, e)
                return@launch
            } catch (e: IOException) {
                if (t == token) fail(t, e)
                return@launch
            }
            ensureActive()
            if (t != token) return@launch
            stateFlow.update { it.copy(measuring = null) }
            val start = if (resumeAt > 0) resumeAt else at // moved while it was loading
            resumeAt = 0.0
            frozen = Gains.freeze(song, rules, render)
            profile = lab
            loadedId = song.id
            publishContext()
            stateFlow.update { it.copy(binaural = frozen?.binaural == true) }
            deck.load(t, LoadSpec(song, render, frozen?.binaural == true, lab, start, wantsPlay))
            deck.setLoop(stateFlow.value.loop)
            measureAhead()
            launch { analysis.waveform(song) }
            queue.items.getOrNull(queue.index + 1)?.let { next -> launch { analysis.waveform(next) } }
            // it takes a while for an Atmos song: the lab joins in when it is there
            if (song.spatial && sound.lab.value != Lab.NONE) {
                val found = try {
                    analysis.labProfile(song, render)
                } catch (_: SecurityException) {
                    null
                } ?: return@launch
                if (t != token) return@launch
                profile = found
                publishContext()
                deck.setProfile(t, found)
            }
        }
    }

    private fun publishContext() {
        val f = frozen ?: return
        if (stateFlow.value.testing) return
        val lab = sound.lab.value
        sound.setContext(
            PlayContext(
                track = Gains.labLevel(f, lab, profile),
                peakDb = Gains.peak(f, rules, lab, sound.convolution.value),
                labEq = lab == Lab.HYBRID && profile != null,
            ),
        )
    }

    // ---------- measure all songs ----------

    private fun needsGain(song: Song) =
        if (song.spatial) rules.needsSpatialGain(song.trackGainDb, song.spatialRender, rules.playRender(sound.spatialMode.value))
        else song.trackGainDb == null

    private fun countMissing() {
        measureFlow.update { it.copy(missing = library.songs.value.count(::needsGain)) }
    }

    override fun measureAll() {
        if (allJob?.isActive == true || library.scan.value.running) return
        val ids = library.songs.value.filter(::needsGain).map { it.id }
        measureFlow.update { it.copy(running = true, done = 0, total = ids.size, failed = emptyList(), part = null) }
        allJob = scope.launch {
            val left = ids.iterator()
            // two at once
            List(2) { launch { while (left.hasNext()) measureOne(left.next()) } }.joinAll()
            measureFlow.update { it.copy(running = false, part = null) }
        }
    }

    private suspend fun measureOne(id: Long) {
        val listed = library.song(id)
        var problem: String? = null
        try {
            val song = if (listed == null) null else library.ensureRead(id)
            if (song == null) problem = "The file is gone"
            // reading the file may have brought its gain
            else if (needsGain(song)) {
                val render = if (song.spatial) rules.playRender(sound.spatialMode.value) else null
                val found = analysis.measure(song, render) { part -> measureFlow.update { it.copy(part = part) } }
                if (found == null) problem = "Could not be decoded" else library.saveMeasurement(id, found)
            }
        } catch (e: SecurityException) {
            problem = e.message ?: "No access"
        } catch (e: IOException) {
            problem = e.message ?: "Could not be read"
        }
        val name = listed?.let { "${it.dir}/${it.fileName}" } ?: "Song $id"
        measureFlow.update { it.copy(done = it.done + 1, part = null, failed = if (problem == null) it.failed else it.failed + "$name: $problem") }
    }

    override fun stopMeasuring() {
        allJob?.cancel()
        allJob = null
        measureFlow.update { it.copy(running = false, part = null) }
    }

    private fun spatialModeChanged(mode: String) {
        countMissing()
        analysis.wantHead(mode)
        measureAhead()
        planNext()
        val song = queue.current ?: return
        val f = frozen ?: return
        if (!song.spatial || loadedId != song.id || rules.playRender(mode) == f.render) return
        // the one case where a gain changes while its song plays: the user switched the render
        resumeAt = positionFlow.value.timeSec
        load(queue.index, wantsPlay)
    }

    private fun advance(auto: Boolean, skipping: Boolean) {
        val i = queue.next(auto, skipping)
        if (i == null) {
            if (auto || skipping) {
                pause()
                seek(0.0)
            }
            return
        }
        load(i, true)
    }

    private fun fail(t: Int, error: Throwable) {
        if (t != token) return
        loadedId = null
        val song = queue.current
        stateFlow.update {
            it.copy(playing = false, loading = false, measuring = null, error = "Play failed: ${error.message ?: song?.title ?: "unknown reason"}")
        }
        if (stateFlow.value.testing) return
        // the next songs would fail the same way: stay here for another try
        if (error is SecurityException) {
            wantsPlay = false
            return
        }
        fails++
        if (fails >= queue.items.size) {
            wantsPlay = false
            seek(0.0)
        } else advance(auto = true, skipping = true)
    }

    // ---------- the next song without a gap ----------

    /**
     * The queue position whose song may follow the current one without a gap; null: it loads the usual way at the end. That
     * needs its gain to be known, the same kind of song (Atmos or not, headphones or not), and no loudness lab or A-B loop.
     * Whether the output can go on unchanged is the deck's to decide.
     */
    private fun follower(): Pair<Int, Song>? {
        val state = stateFlow.value
        val now = frozen ?: return null
        val current = queue.current ?: return null
        if (state.testing || state.loading || state.loop != null || sound.lab.value != Lab.NONE || loadedId != current.id) return null
        val index = queue.peek() ?: return null
        val song = queue.items[index]
        if (song.spatial != current.spatial) return null
        if (!song.spatial && song.trackGainDb == null && !song.unread) return null
        val render = if (song.spatial) rules.playRender(sound.spatialMode.value) else null
        if ((render != null && render != "stereo") != now.binaural) return null
        return index to song
    }

    /** Brings the deck's prepared song in line with what would play next. */
    private fun planNext() {
        val (index, listed) = follower() ?: return dropPlan()
        if (listed.unread) {
            // its gain is in the file: read it, then look again
            if (planning == listed.id) return
            dropPlan()
            planning = listed.id
            planJob = scope.launch {
                try {
                    library.ensureRead(listed.id)
                } catch (_: SecurityException) {
                } catch (_: IOException) {
                }
            }
            return
        }
        val render = if (listed.spatial) rules.playRender(sound.spatialMode.value) else null
        val gain = Gains.freeze(listed, rules, render)
        val context = PlayContext(track = gain.level, peakDb = Gains.peak(gain, rules, Lab.NONE, sound.convolution.value))
        val was = plan
        if (was != null && was.index == index && was.songId == listed.id && was.context == context) return
        dropPlan()
        val p = Plan(index, listed.id, ++tokens, gain, context)
        plan = p
        deck.prepareNext(token, p.token, LoadSpec(listed, render, gain.binaural, autoplay = true), context)
    }

    private fun forgetPlan() {
        plan = null
        planJob?.cancel()
        planning = null
    }

    private fun dropPlan() {
        val had = plan != null
        forgetPlan()
        if (had) deck.cancelNext()
    }

    override fun advanced(token: Int, durationSec: Double) {
        // older than the song loaded now: nothing to do
        if (token <= this.token) return
        val p = plan?.takeIf { it.token == token && queue.items.getOrNull(it.index)?.id == it.songId }
        // the queue changed while the deck was already going over: load what really follows
        if (p == null) return advance(auto = true, skipping = false)
        forgetPlan()
        this.token = token
        queue.advanceTo(p.index)
        val song = queue.current ?: return
        loadedId = song.id
        frozen = p.frozen
        profile = null
        fails = 0
        resumeAt = 0.0
        lastHistoryId = null
        positionFlow.value = Position(0.0, if (durationSec > 0) durationSec else song.durationSec)
        stateFlow.update { it.copy(binaural = p.frozen.binaural, error = null) }
        publishContext()
        publish()
        measureAhead()
        scope.launch { analysis.waveform(song) }
        queue.items.getOrNull(queue.index + 1)?.let { next -> scope.launch { analysis.waveform(next) } }
    }

    // ---------- the deck's events ----------

    override fun opened(token: Int, durationSec: Double, output: String, pure: Boolean, held: Boolean) {
        if (token != this.token) return
        if (held) wantsPlay = false
        positionFlow.update { it.copy(durationSec = if (durationSec > 0) durationSec else it.durationSec) }
        stateFlow.update { it.copy(loading = false, output = output, pure = pure) }
        planNext()
    }

    override fun playing(token: Int) {
        if (token != this.token) return
        fails = 0
        stateFlow.update { it.copy(playing = true, loading = false, error = null) }
    }

    override fun position(token: Int, timeSec: Double) {
        if (token != this.token || stateFlow.value.testing) return
        val duration = positionFlow.value.durationSec
        positionFlow.value = Position(timeSec, duration)
        val song = queue.current ?: return
        val playing = stateFlow.value.playing
        val step = PlayCounting.listen(listen, PlayCounting.Sample(song.id, timeSec, now(), playing, duration.takeIf { it > 0 } ?: song.durationSec))
        listen = step.state
        if (step.played) scope.launch { library.recordPlay(song.id) }
        if (playing && lastHistoryId != song.id) {
            lastHistoryId = song.id
            val held = listOfNotNull(clearedCurrent?.takeIf { it.id != song.id })
            clearedCurrent = null
            historyFlow.update { it + held + song }
        }
    }

    override fun ended(token: Int) {
        if (token != this.token) return
        stateFlow.update { it.copy(playing = false) }
        lastHistoryId = null
        if (queue.repeat == Repeat.ONE) {
            deck.seek(0.0)
            deck.play()
        } else advance(auto = true, skipping = false)
    }

    override fun failed(token: Int, error: Throwable) = fail(token, error)

    override fun sinkGone(token: Int, timeSec: Double) {
        if (token != this.token) return
        if (stateFlow.value.testing) return stopTestSong()
        resumeAt = timeSec
        loadedId = null
        load(queue.index, false)
    }

    /** Set by the deck when the song's sink came from the outputs provider. */
    fun outputIsExternal(token: Int, value: Boolean) {
        if (token == this.token) external = value
    }

    // ---------- measuring ahead ----------

    /** The next song that needs a gain or a peak: the current one, then those after it, then the earlier ones. */
    private fun nextToMeasure(): Pair<Song, String?>? {
        val at = queue.index
        val order = listOfNotNull(queue.current, queue.peek()?.let(queue.items::getOrNull)) + queue.items.drop(at + 1) + queue.items.take(maxOf(0, at))
        val render = rules.playRender(sound.spatialMode.value)
        for (song in order) {
            val r = if (song.spatial) render else null
            val wants = if (song.spatial) {
                rules.needsSpatialGain(song.trackGainDb, song.spatialRender, render) || song.peakDb == null
            } else {
                // the current song without a gain is measured by its load
                (song.trackGainDb == null && song.id != queue.current?.id) || (song.trackGainDb != null && song.peakDb == null)
            }
            if (wants && key(song, r) !in tried) return song to r
        }
        return null
    }

    private fun key(song: Song, render: String?) = "${song.id}:${render ?: ""}"

    /** One song at a time in the background; it picks from the queue as it is then. */
    private fun measureAhead() {
        if (measureJob?.isActive == true) return
        measureJob = scope.launch {
            while (true) {
                val (listed, render) = nextToMeasure() ?: break
                tried.add(key(listed, render))
                var song = listed
                val found = try {
                    if (listed.unread) {
                        song = library.ensureRead(listed.id) ?: continue
                        // reading the file may have brought the gain (or shown it is Atmos: it comes up again as that)
                        if (song.spatial != listed.spatial || (song.trackGainDb != null && song.peakDb != null)) continue
                    }
                    analysis.measure(song, render) {}
                } catch (_: SecurityException) {
                    null
                } catch (_: IOException) {
                    null
                } ?: continue
                // a gain that is there is never replaced (an Atmos song's gain of another render is)
                val keep = !song.spatial && song.trackGainDb != null ||
                    song.spatial && !rules.needsSpatialGain(song.trackGainDb, song.spatialRender, render!!)
                library.saveMeasurement(song.id, if (keep) found.copy(trackGainDb = null, loudnessLufs = null) else found)
            }
        }
    }

    private fun publish() {
        stateFlow.update { it.copy(queue = queue.items, index = queue.index, shuffle = queue.shuffle, repeat = queue.repeat, heard = queue.heardPositions()) }
        planNext()
    }

    private fun Song.with(m: Measurement) = copy(
        trackGainDb = m.trackGainDb ?: trackGainDb,
        loudnessLufs = m.loudnessLufs ?: loudnessLufs,
        peakDb = m.peakDb ?: peakDb,
        channels = m.channels ?: channels,
        sampleRate = m.sampleRate ?: sampleRate,
        durationSec = m.durationSec ?: durationSec,
        spatialRender = m.spatialRender ?: spatialRender,
    )
}
