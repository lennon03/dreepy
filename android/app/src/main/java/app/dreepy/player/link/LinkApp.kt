package app.dreepy.player.link

import app.dreepy.core.Filter
import app.dreepy.core.Settings
import app.dreepy.core.settingsFromJson
import app.dreepy.core.settingsToJson
import app.dreepy.core.switchProfile
import app.dreepy.player.library.LIKED
import app.dreepy.player.library.Library
import app.dreepy.player.library.Measurement
import app.dreepy.player.library.Song
import app.dreepy.player.playback.LibraryModeState
import app.dreepy.player.playback.Player
import app.dreepy.player.playback.Gains
import app.dreepy.player.sound.SoundStore
import app.dreepy.player.wishlist.RemoteWishlist
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.coroutines.CoroutineContext
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/** What the sound page of the computer works on; `SoundStore`, or a fake in tests. */
interface RemoteSound {
    val current: Settings
    fun change(edit: (Settings) -> Settings)
}

fun SoundStore.remote(): RemoteSound = object : RemoteSound {
    override val current get() = settings.value
    override fun change(edit: (Settings) -> Settings) = changeRemote(edit)
}

/**
 * What a paired computer can ask for (docs/next/LINK.md). Requests come on the server's threads; the library and the player
 * are used on `main`.
 */
class LinkApp(
    private val library: Library,
    private val player: Player,
    private val sound: RemoteSound,
    private val libraryMode: StateFlow<LibraryModeState>,
    private val store: LinkStore,
    private val main: CoroutineContext,
    private val pollMs: Long = 20_000,
    /** The computer answered what the phone asked for. */
    private val answered: (ok: Boolean, message: String) -> Unit = { _, _ -> },
    private val wishlist: RemoteWishlist? = null,
    /** Songs the computer sends. */
    private val inbox: Inbox? = null,
) : LinkServer.App {
    private val commands = ConcurrentHashMap<String, LinkedBlockingQueue<JSONObject>>()
    private val seen = ConcurrentHashMap<String, Long>()

    private fun queue(peer: String) = commands.getOrPut(peer) { LinkedBlockingQueue(4) }

    /** Heard from in the last half minute. */
    fun connected(peer: String): Boolean = seen[peer].let { it != null && System.nanoTime() - it < 30_000_000_000L }

    fun forget(peer: String) {
        commands.remove(peer)
        seen.remove(peer)
    }

    /** The phone's queue, from where it is, to play on the computer; false when there is nothing to hand over. */
    suspend fun sendToComputer(peer: String): Boolean = withContext<Boolean>(main) {
        val state = player.state.value
        if (state.current == null || state.testing) return@withContext false
        val from = maxOf(0, state.index - 20)
        val songs = state.queue.subList(from, minOf(state.queue.size, state.index + 200))
        val command = JSONObject().put("cmd", "play").put("songs", JSONArray(songs.map(::descriptor)))
            .put("index", state.index - from).put("position", player.position.value.timeSec)
        queue(peer).clear()
        queue(peer).offer(command)
    }

    override fun handle(peer: String, body: ByteArray): ByteArray {
        seen[peer] = System.nanoTime()
        val request = JSONObject(body.decodeToString())
        val answer = when (request.getString("op")) {
            // waits on this thread, not on main
            "poll" -> queue(peer).poll(pollMs, TimeUnit.MILLISECONDS) ?: JSONObject()
            // writing files does not hold up main either
            "file.begin", "file.put", "file.end" ->
                inbox?.handle(peer, request) ?: failed("This phone's Dreepy does not know that yet.")
            else -> runBlocking(main) { run(peer, request) }
        }
        seen[peer] = System.nanoTime()
        return answer.toString().encodeToByteArray()
    }

    private suspend fun run(peer: String, q: JSONObject): JSONObject {
        library.awaitLoaded()
        return when (q.getString("op")) {
            "hello" -> ok().put("libraryMode", libraryMode.value.enabled)
            "data" -> data(peer)
            "apply" -> apply(peer, q)
            "file.done" -> ok().also { inbox?.done() }
            "play" -> play(q)
            "pause" -> ok().also { player.pause() }
            "state" -> state()
            "done" -> ok().also {
                if (q.optBoolean("ok")) player.pause()
                answered(q.optBoolean("ok"), q.optString("message"))
            }
            "sound" -> soundState()
            "sound.profile" -> {
                val id = q.getString("id")
                if (sound.current.profiles.none { it.id == id }) return failed("That profile is gone.")
                sound.change { switchProfile(it, id) }
                soundState()
            }
            "sound.edit" -> {
                sound.change { edit(it, q) }
                soundState()
            }
            "sound.copy" -> copyProfile(q)
            else -> failed("This phone's Dreepy does not know that yet.")
        }
    }

    private fun ok() = JSONObject().put("ok", true)
    private fun failed(message: String) = JSONObject().put("ok", false).put("message", message)

    private fun liked(): Set<Long> = library.playlists.value.firstOrNull { it.name == LIKED }?.songIds?.toHashSet() ?: emptySet()

    private fun descriptor(s: Song) = JSONObject().put("id", s.id).put("title", s.title).put("artist", s.artist)
        .put("album", s.album).put("sec", s.durationSec).put("file", s.fileName).put("size", s.size)
        .put("track", s.trackNo ?: 0)

    private fun data(peer: String): JSONObject {
        val liked = liked()
        val songs = library.songs.value.map { s ->
            descriptor(s).put("lufs", s.loudnessLufs ?: JSONObject.NULL).put("peak", s.peakDb ?: JSONObject.NULL)
                .put("spatial", s.spatial).put("own", maxOf(0, s.plays - store.playsFromAll(s.id)))
                .put("other", store.playsFrom(peer, s.id)).put("liked", s.id in liked)
        }
        val out = ok().put("songs", JSONArray(songs)).put("receive", inbox?.ready == true)
        // off, nothing of the list is told
        wishlist?.let { w ->
            out.put("wishlist", JSONObject().put("on", w.isOn).apply { if (w.isOn) put("items", w.wire()) })
        }
        return out
    }

    private suspend fun apply(peer: String, q: JSONObject): JSONObject {
        for (o in q.objects("loudness")) {
            val song = library.song(o.getLong("id")) ?: continue
            val lufs = o.optDouble("lufs")
            val peak = o.optDouble("peak").takeIf { it.isFinite() && it in -60.0..12.0 && song.peakDb == null }
            // a song quieter than this is measured here rather than raised this far on another device's word
            if (song.spatial || !lufs.isFinite() || lufs !in -40.0..0.0) continue
            val gain = (Gains.REFERENCE_LUFS - lufs).takeIf { song.trackGainDb == null }
            if (gain == null && peak == null) continue
            library.saveMeasurement(song.id, Measurement(trackGainDb = gain, loudnessLufs = gain?.let { lufs }, peakDb = peak))
        }
        val counts = mutableMapOf<Long, Int>()
        for (o in q.objects("plays")) {
            val song = library.song(o.getLong("id")) ?: continue
            val n = o.getInt("n").coerceIn(0, 1_000_000)
            val before = store.playsFrom(peer, song.id)
            if (n <= before) continue
            library.setPlays(song.id, song.plays + n - before)
            counts[song.id] = n
        }
        if (counts.isNotEmpty()) store.setPlaysFrom(peer, counts)
        val liked = liked()
        val add = q.ids("like").filter { it !in liked && library.song(it) != null }
        if (add.isNotEmpty()) library.toggleLiked(add)
        val remove = q.ids("unlike").filter { it in liked }
        if (remove.isNotEmpty()) library.toggleLiked(remove)
        val gone = q.optJSONArray("wishRemove")?.let { a -> List(a.length()) { a.getString(it) } } ?: emptyList()
        wishlist?.merge(q.optJSONArray("wishAdd") ?: JSONArray(), gone)
        return ok()
    }

    private fun play(q: JSONObject): JSONObject {
        if (libraryMode.value.blocked) return failed("Library mode is on and the phone has no headphones connected.")
        val index = q.optInt("index")
        val ids = q.ids("ids")
        val start = ids.getOrNull(index)?.let(library::song) ?: return failed("That song is not on the phone.")
        val songs = ids.mapNotNull(library::song)
        player.play(songs, songs.indexOf(start))
        val at = q.optDouble("position")
        if (at.isFinite() && at > 0) player.seek(at)
        return ok()
    }

    private fun state(): JSONObject {
        val s = player.state.value
        val out = ok().put("playing", s.playing).put("position", player.position.value.timeSec)
        s.current?.takeIf { !s.testing }?.let { out.put("song", descriptor(it)) }
        return out
    }

    private fun soundState() = ok().put("settings", settingsToJson(sound.current))
        .put("libraryMode", libraryMode.value.enabled)

    private fun edit(from: Settings, q: JSONObject): Settings {
        var s = from
        if (q.has("volumeEqEnabled")) s = s.copy(volumeEqEnabled = q.getBoolean("volumeEqEnabled"))
        if (q.has("fixedEnabled")) s = s.copy(fixedEnabled = q.getBoolean("fixedEnabled"))
        q.optDouble("preampDb").takeIf { it.isFinite() }?.let { s = s.copy(preampDb = it.coerceIn(-30.0, 12.0)) }
        q.optDouble("boostAmount").takeIf { it.isFinite() }?.let { s = s.copy(boostAmount = it.coerceIn(0.0, 2.0)) }
        // the computer sends them as the settings JSON has them, so the core reads them
        q.optJSONArray("fixedFilters")?.let { filters ->
            val read: List<Filter> = settingsFromJson(
                JSONObject(settingsToJson(s)).put("fixedFilters", filters).toString(), 100.0,
            ).fixedFilters
            s = s.copy(fixedFilters = read)
        }
        return s
    }

    /** The computer's profile as a new one here: its sound, for this phone's headphones, levels and limit. */
    private fun copyProfile(q: JSONObject): JSONObject {
        val theirs = settingsFromJson(q.getString("settings"), 100.0)
        val id = q.getString("id")
        val source = theirs.profiles.firstOrNull { it.id == id } ?: return failed("That profile is gone.")
        // the active profile's sound is in the settings themselves
        val active = theirs.profileId == id
        val name = q.optString("name").ifBlank { source.name }.take(40) + " (computer)"
        var added = false
        sound.change { from ->
            val old = from.profiles.firstOrNull { it.name == name }
            val newId = old?.id ?: ("p" + System.currentTimeMillis().toString(36))
            val here = from.profiles.first { it.id == from.profileId }
            val profile = here.copy(
                id = newId,
                name = name,
                groups = if (active) theirs.groups else source.groups,
                fixedFilters = if (active) theirs.fixedFilters else source.fixedFilters,
                gear = from.gear,
                markers = from.markers,
                volumeWarnPercent = from.volumeWarnPercent,
                preampDb = if (active) theirs.preampDb else source.preampDb,
                boostAmount = if (active) theirs.boostAmount else source.boostAmount,
                volumeEqEnabled = if (active) theirs.volumeEqEnabled else source.volumeEqEnabled,
                fixedEnabled = if (active) theirs.fixedEnabled else source.fixedEnabled,
            )
            if (old == null && from.profiles.size >= MAX_PROFILES) return@change from
            added = true
            // the list changes first, then it is switched to, so what was active is kept in its own profile
            val listed = if (old == null) from.profiles + profile
            else from.profiles.map { if (it.id == newId) profile else it }
            if (newId == from.profileId) {
                from.copy(
                    profiles = listed, groups = profile.groups, fixedFilters = profile.fixedFilters, preampDb = profile.preampDb,
                    boostAmount = profile.boostAmount, volumeEqEnabled = profile.volumeEqEnabled, fixedEnabled = profile.fixedEnabled,
                )
            } else switchProfile(from.copy(profiles = listed), newId)
        }
        return if (added) soundState() else failed("The phone has no room for another profile.")
    }

    private fun JSONObject.objects(key: String): List<JSONObject> =
        optJSONArray(key)?.let { a -> List(a.length()) { a.getJSONObject(it) } } ?: emptyList()

    private fun JSONObject.ids(key: String): List<Long> =
        optJSONArray(key)?.let { a -> List(a.length()) { a.getLong(it) } } ?: emptyList()

    private companion object {
        const val MAX_PROFILES = 8
    }
}
