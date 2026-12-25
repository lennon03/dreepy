package app.dreepy.player.library

import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import android.os.SystemClock
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.joinAll
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import org.json.JSONException
import org.json.JSONObject
import java.io.IOException
import java.time.Instant
import java.util.concurrent.ConcurrentHashMap

private const val DB_NAME = "library.db"
private const val ASK_AGAIN_MS = 7 * 24 * 3600_000L
/** How many files a scan reads at once. */
private const val AHEAD = 4
/** While a scan runs, what it has read is shown this often. */
private const val SHOW_EVERY_MS = 2000L
/** Scans that follow each other within this are one report. */
private const val SAME_SCAN_MS = 60_000L

/** The "folder" of the songs added one by one: not a tree, each song has its own permission. */
internal const val SINGLES_URI = "dreepy:single"
private const val SINGLES_NAME = "Added songs"

/** A file found in a folder: its path inside it and the document id of the folder it is in. */
private class Found(val path: String, val entry: Entry, val dirId: String)

@OptIn(ExperimentalCoroutinesApi::class)
class LibraryImpl internal constructor(
    private val context: Context,
    scope: CoroutineScope,
    private val source: MusicSource,
    private val index: SongIndex,
    private val http: Http,
    dbName: String?,
    private val now: () -> Long = System::currentTimeMillis,
) : Library {
    constructor(context: Context, scope: CoroutineScope) :
        this(context.applicationContext, scope, SafSource(context.applicationContext), MediaStoreIndex(context.applicationContext), plainHttp, DB_NAME)

    /** The one thread everything below is read and written on; files are read beside it. */
    private val dbThread = Dispatchers.IO.limitedParallelism(1)
    private val jobs = SupervisorJob(scope.coroutineContext[Job])
    private val work = CoroutineScope(scope.coroutineContext + jobs + dbThread)

    private val db = LibraryDb(context, dbName)
    private val reader = SongReader(context, source::open)
    private val covers = CoverCache(context, reader, source::open)
    private val prefs = context.getSharedPreferences("library", Context.MODE_PRIVATE)

    private val folderRows = LinkedHashMap<Long, FolderRow>()
    private val rows = LinkedHashMap<Long, SongRow>()
    private val lists = LinkedHashMap<Long, Playlist>()
    private val byId = ConcurrentHashMap<Long, Song>()
    /** What each song's cover is found by, readable from any thread. */
    private val coverRefs = ConcurrentHashMap<Long, CoverRef>()
    private var preparing: Job? = null
    private val reading = HashMap<Long, Deferred<Unit>>()
    /** The song's own lyrics (file or tags), looked up once while the app is open; a scan forgets them. */
    private val ownLyrics = HashMap<Long, Lyrics?>()
    private val scanLock = Mutex()

    private val songsFlow = MutableStateFlow<List<Song>>(emptyList())
    private val foldersFlow = MutableStateFlow<List<Folder>>(emptyList())
    private val playlistsFlow = MutableStateFlow<List<Playlist>>(emptyList())
    private val scanFlow = MutableStateFlow(ScanState())
    private val reportFlow = MutableStateFlow(prefs.getString("report", null)?.split('\n') ?: emptyList())
    override val songs: StateFlow<List<Song>> = songsFlow
    override val folders: StateFlow<List<Folder>> = foldersFlow
    override val playlists: StateFlow<List<Playlist>> = playlistsFlow
    override val scan: StateFlow<ScanState> = scanFlow
    override val scanReport: StateFlow<List<String>> = reportFlow

    private val reports = ArrayList<FolderReport>()
    private var reportedAt = 0L

    private val loaded: Job = work.launch { load() }

    override fun song(id: Long): Song? = byId[id]

    override fun mediaPermission(): String? {
        val missing = index.missingPermission()
        if (missing != null) prefs.edit().putBoolean("media_asked", true).apply() // the UI is about to ask
        return missing
    }

    // ---------- what is shown ----------
    private fun dirOfRow(r: SongRow): String {
        val root = folderRows[r.folderId]?.name ?: ""
        val sub = r.path.substringBeforeLast('/', "")
        return if (sub.isEmpty()) root else "$root/$sub"
    }

    private fun public(r: SongRow) = Song(
        id = r.id, uri = r.uri, folderId = r.folderId, dir = dirOfRow(r), fileName = r.path.substringAfterLast('/'),
        size = r.size, modified = r.mtime, title = r.title, artist = r.artist, albumArtist = r.albumArtist, album = r.album,
        trackNo = r.trackNo, discNo = r.discNo, year = r.year, genre = r.genre, composer = r.composer, durationSec = r.duration,
        trackGainDb = r.trackGain, albumGainDb = r.albumGain, loudnessLufs = r.loudness,
        peakDb = knownPeakDb(r.peakDb, r.profilePeakDb, r.spatial, r.channels, r.measured, r.trackGain, r.trackPeak),
        capped = !r.measured && isGainCapped(r.trackGain, r.trackPeak),
        channels = r.channels, sampleRate = r.sampleRate, bits = r.bits,
        // not known until the file is read: the cover is asked for, and says so
        hasArt = r.picture != false || r.coverUri != null,
        format = r.format, addedAt = r.addedAt, plays = r.plays, playedAt = r.playedAt,
        spatial = r.spatial, spatialRender = r.spatialRender, unread = r.unread,
    )

    private fun coverRef(r: SongRow) = CoverRef(r.uri, r.format, r.coverUri, r.coverVersion, r.size, r.mtime, r.picture)

    private fun publishCover(r: SongRow) {
        val ref = coverRef(r)
        if (coverRefs[r.id] != ref) coverRefs[r.id] = ref // the same one keeps its key, which is worked out once
    }

    private fun publishSongs() {
        val list = rows.values.map { r ->
            publishCover(r)
            // a song that did not change is the same object again, so lists and screens can tell at once
            public(r).let { made -> byId[r.id]?.takeIf { it == made } ?: made }
        }
        byId.keys.retainAll(rows.keys)
        coverRefs.keys.retainAll(rows.keys)
        for (s in list) byId[s.id] = s
        if (list != songsFlow.value) songsFlow.value = list
    }

    private fun publishSong(r: SongRow) {
        val s = public(r)
        publishCover(r)
        if (byId[s.id] == s) return
        byId[s.id] = s
        songsFlow.value = songsFlow.value.map { if (it.id == s.id) s else it }
    }

    private fun publishFolders() {
        foldersFlow.value = folderRows.values.map { Folder(it.id, it.name, it.uri, it.uri == SINGLES_URI) }
    }

    private fun publishPlaylists() {
        playlistsFlow.value = lists.values.toList()
    }

    private fun load() {
        for (f in db.folders()) folderRows[f.id] = f
        for (r in db.songs()) rows[r.id] = r
        for (p in db.playlists()) lists[p.id] = p
        publishFolders()
        publishSongs()
        publishPlaylists()
        // what a scan did not get to before the app was closed; nothing is dropped here, only a scan the user asked for does that
        val unfinished = folderRows.values.filter { f -> f.scanning || rows.values.any { it.folderId == f.id && it.unread && !it.unreadable } }
        if (unfinished.isEmpty()) prepareCovers()
        else {
            runScan { report ->
                for (f in unfinished) {
                    if (f.uri == SINGLES_URI) scanSingles(f, drop = false, report)
                    else if (source.allowed(Uri.parse(f.uri))) scanFolder(f, complete = false, asked = false, report)
                }
            }
        }
    }

    /** Waits until everything asked for so far is done (tests). */
    internal suspend fun awaitIdle() {
        while (true) {
            val running = jobs.children.toList()
            if (running.isEmpty()) return
            running.joinAll()
        }
    }

    // ---------- folders and scanning ----------
    override fun addFolder(treeUri: Uri) {
        work.launch {
            loaded.join()
            val picked = try {
                source.take(treeUri)
            } catch (e: Exception) {
                scanFlow.value = scanFlow.value.copy(error = "Could not open this folder: ${e.message}")
                return@launch
            }
            val folder = folderRows.values.firstOrNull { it.uri == treeUri.toString() }
                ?: FolderRow(uri = treeUri.toString(), name = picked.name, docId = picked.id).also {
                    db.put(it)
                    folderRows[it.id] = it
                    publishFolders()
                }
            runScan { report -> scanFolder(folder, complete = true, asked = true, report) }
        }
    }

    override fun rescan() {
        work.launch {
            loaded.join()
            runScan { report ->
                for (f in folderRows.values.toList()) {
                    if (f.uri == SINGLES_URI) scanSingles(f, drop = true, report)
                    else if (!source.allowed(Uri.parse(f.uri))) scanFlow.value = scanFlow.value.copy(error = "No access to “${f.name}”. Remove it and add it again.")
                    else scanFolder(f, complete = true, asked = true, report)
                }
            }
        }
    }

    override suspend fun awaitLoaded() = loaded.join()

    override suspend fun rescanFolder(id: Long) {
        val done = work.launch {
            loaded.join()
            runScan { report ->
                val f = folderRows[id] ?: return@runScan
                if (f.uri == SINGLES_URI) scanSingles(f, drop = true, report)
                else if (!source.allowed(Uri.parse(f.uri))) scanFlow.value = scanFlow.value.copy(error = "No access to “${f.name}”. Remove it and add it again.")
                else scanFolder(f, complete = true, asked = false, report)
            }.join()
        }
        done.join()
    }

    override fun removeFolder(id: Long) {
        work.launch {
            loaded.join()
            val folder = folderRows.remove(id) ?: return@launch // a scan of it stops when it sees this
            val own = rows.values.filter { it.folderId == id }
            val gone = own.map { it.id }.toHashSet()
            rows.keys.removeAll(gone)
            db.deleteFolder(id)
            for (p in lists.values.toList()) {
                val left = p.songIds.filterNot { it in gone }
                if (left.size != p.songIds.size) lists[p.id] = db.put(p.copy(songIds = left))
            }
            if (folder.uri == SINGLES_URI) own.forEach { source.releaseFile(Uri.parse(it.uri)) }
            else if (folderRows.values.none { it.uri == folder.uri }) source.release(Uri.parse(folder.uri))
            publishFolders()
            publishSongs()
            publishPlaylists()
        }
    }

    // ---------- songs added one by one ----------
    override fun addSongs(uris: List<Uri>) {
        if (uris.isEmpty()) return
        work.launch {
            loaded.join()
            runScan { report ->
                var folder = folderRows.values.firstOrNull { it.uri == SINGLES_URI }
                val have = rows.values.filter { it.folderId == folder?.id }.map { it.uri }.toHashSet()
                val failed = ArrayList<String>()
                val picked = ArrayList<Entry>()
                var full = 0
                for (uri in uris.distinct()) {
                    if (uri.toString() in have) continue
                    var name = uri.lastPathSegment ?: uri.toString()
                    try {
                        val entry = withContext(Dispatchers.IO) { source.stat(uri) } ?: throw IOException("the file is gone")
                        name = entry.name
                        if (extensionOf(name) !in AUDIO_EXTENSIONS) failed.add("$name: not a song Dreepy can play")
                        else if (!source.takeFile(uri)) full++
                        else picked.add(entry)
                    } catch (e: Exception) {
                        if (e is kotlinx.coroutines.CancellationException) throw e
                        failed.add("$name: ${e.message ?: e.javaClass.simpleName}")
                    }
                }
                if (full > 0) failed.add("$full not added: Android lets an app keep only so many single files. Add their folder instead.")
                if (picked.isNotEmpty()) {
                    val to = folder ?: FolderRow(uri = SINGLES_URI, name = SINGLES_NAME, docId = "").also {
                        db.put(it)
                        folderRows[it.id] = it
                        publishFolders()
                        folder = it
                    }
                    // listed at once, and kept: a start of the app goes on reading them
                    val made = picked.map { newRow(to, Found(it.name, it, ""), null) }
                    db.transaction { for (r in made) db.put(r) }
                    for (r in made) rows[r.id] = r
                    publishSongs()
                }
                failed.firstOrNull()?.let { scanFlow.value = scanFlow.value.copy(error = it) }
                val to = folder
                if (to != null) scanSingles(to, drop = true, report, failed)
                else if (failed.isNotEmpty()) report.add(FolderReport(SINGLES_NAME).also { it.failed.addAll(failed) })
            }
        }
    }

    /** Reads the added songs that are new or have changed. `drop`: one whose file is gone leaves the library. */
    private suspend fun scanSingles(folder: FolderRow, drop: Boolean, reports: MutableList<FolderReport>, failed: List<String> = emptyList()) {
        if (folder.id !in folderRows) return
        folder.scanning = true
        db.put(folder)
        val report = FolderReport(folder.name)
        report.failed.addAll(failed)
        val since = SystemClock.elapsedRealtime()
        try {
            val own = rows.values.filter { it.folderId == folder.id }
            report.found = own.size
            scanFlow.value = scanFlow.value.copy(total = scanFlow.value.total + own.size)
            for (was in own) {
                if (folder.id !in folderRows) break
                val uri = Uri.parse(was.uri)
                val stat = withContext(Dispatchers.IO) { runCatching { source.stat(uri) } }
                val entry = stat.getOrNull()
                if (entry != null) {
                    val result = if (sameFile(was, entry)) Result.success(null) else withContext(Dispatchers.IO) { readFile(was.uri, extensionOf(entry.name)) }
                    if (folder.id !in folderRows) break
                    keep(folder, Found(entry.name.ifEmpty { was.path }, entry, ""), was, result, null, report)
                } else if (stat.isSuccess) {
                    if (drop) {
                        rows.remove(was.id)
                        db.deleteSong(was.id)
                        source.releaseFile(uri)
                    }
                } else {
                    val said = "${was.path}: ${stat.exceptionOrNull()?.message}"
                    report.failed.add(said)
                    if (scanFlow.value.error == null) scanFlow.value = scanFlow.value.copy(error = said)
                }
                scanFlow.value = scanFlow.value.copy(done = scanFlow.value.done + 1)
            }
            report.readMs = SystemClock.elapsedRealtime() - since
            report.totalMs = report.readMs
            reports.add(report)
        } finally {
            if (folder.id in folderRows) {
                folder.scanning = false
                db.put(folder)
            }
        }
    }

    /** Runs scans one after another, with their progress. */
    private fun runScan(job: suspend (MutableList<FolderReport>) -> Unit): Job =
        work.launch {
            scanLock.withLock {
                scanFlow.value = ScanState(running = true)
                ownLyrics.clear() // files may have changed
                val report = ArrayList<FolderReport>()
                try {
                    job(report)
                } catch (e: kotlinx.coroutines.CancellationException) {
                    throw e
                } catch (e: Exception) {
                    scanFlow.value = scanFlow.value.copy(error = e.message ?: e.toString())
                } finally {
                    keepReport(report)
                    publishSongs()
                    scanFlow.value = scanFlow.value.copy(running = false)
                    prepareCovers()
                }
            }
        }

    private fun keepReport(report: List<FolderReport>) {
        if (report.isEmpty()) return
        val time = now()
        if (time - reportedAt >= SAME_SCAN_MS) reports.clear()
        reportedAt = time
        reports.removeAll { old -> report.any { it.folder == old.folder } }
        reports.addAll(report)
        val lines = reportLines(Instant.ofEpochMilli(time).toString(), reports)
        reportFlow.value = lines
        prefs.edit().putString("report", lines.joinToString("\n")).apply()
    }

    /** Every file under a folder, in the order of the listings. */
    private suspend fun walk(tree: Uri, rootId: String): List<Found> {
        // folders are listed side by side: a phone's storage answers slowly, one question at a time
        val slots = Semaphore(4)
        suspend fun go(id: String, at: String): List<Found> = coroutineScope {
            val entries = slots.withPermit { source.list(tree, id) }
            entries.map { e ->
                val path = if (at.isEmpty()) e.name else "$at/${e.name}"
                async { if (e.dir) go(e.id, path) else listOf(Found(path, e, id)) }
            }.awaitAll().flatten()
        }
        return withContext(Dispatchers.IO) { go(rootId, "") }
    }

    private fun sameFile(r: SongRow, e: Entry) = !r.unread && r.size == e.size && r.mtime == e.modified

    /**
     * Reads the tags of a folder's new or changed songs. `complete`: songs no longer in it are dropped. `asked`: the user is
     * there, and has been asked for the media permission.
     */
    private suspend fun scanFolder(folder: FolderRow, complete: Boolean, asked: Boolean, reports: MutableList<FolderReport>) {
        if (folder.id !in folderRows) return
        folder.scanning = true
        db.put(folder)
        val report = FolderReport(folder.name)
        val since = SystemClock.elapsedRealtime()
        fun elapsed(from: Long) = SystemClock.elapsedRealtime() - from
        try {
            val tree = Uri.parse(folder.uri)
            val all = walk(tree, folder.docId)
            report.listMs = elapsed(since)
            if (folder.id !in folderRows) return
            val files = all.filter { extensionOf(it.entry.name) in AUDIO_EXTENSIONS }.distinctBy { it.path }
            val folderCovers = all.filter { coverRank(it.entry.name) >= 0 }.groupBy { it.dirId }
                .mapValues { (_, list) -> list.minBy { coverRank(it.entry.name) }.entry }
            val old = rows.values.filter { it.folderId == folder.id }.associateByTo(HashMap()) { it.path }
            scanFlow.value = scanFlow.value.copy(total = scanFlow.value.total + files.size)
            report.found = files.size
            report.fresh = files.count { it.path !in old }
            addQuick(folder, files, folderCovers, old, asked, report)

            val started = SystemClock.elapsedRealtime()
            var shown = started
            coroutineScope {
                // several files are read at once, and stored one by one in the order of the list
                val pending = ArrayDeque<Triple<Found, SongRow?, Deferred<Result<RawTags?>>>>()
                suspend fun storeNext() {
                    val (f, was, got) = pending.removeFirst()
                    val result = got.await()
                    if (folder.id !in folderRows) return
                    keep(folder, f, was, result, folderCovers[f.dirId], report)
                    scanFlow.value = scanFlow.value.copy(done = scanFlow.value.done + 1)
                    if (elapsed(shown) > SHOW_EVERY_MS) {
                        publishSongs()
                        shown = SystemClock.elapsedRealtime()
                    }
                }
                for (f in files) {
                    if (folder.id !in folderRows) break // removed meanwhile
                    val was = old.remove(f.path)
                    val unchanged = was != null && sameFile(was, f.entry)
                    pending.addLast(
                        Triple(f, was, async(Dispatchers.IO) { if (unchanged) Result.success(null) else readFile(f.entry.uri, extensionOf(f.entry.name)) }),
                    )
                    if (pending.size >= AHEAD) storeNext()
                }
                while (pending.isNotEmpty()) storeNext()
            }
            if (complete && folder.id in folderRows) {
                db.transaction {
                    for (r in old.values) {
                        rows.remove(r.id)
                        db.deleteSong(r.id)
                    }
                }
            }
            report.readMs = elapsed(started)
            report.totalMs = elapsed(since)
            reports.add(report)
        } finally {
            if (folder.id in folderRows) {
                folder.scanning = false
                db.put(folder)
            }
        }
    }

    private fun readFile(uri: String, ext: String): Result<RawTags?> = try {
        Result.success(reader.read(Uri.parse(uri), ext))
    } catch (e: Exception) {
        Result.failure(e)
    } catch (e: OutOfMemoryError) {
        Result.failure(IOException("too big to read"))
    }

    private fun newRow(folder: FolderRow, f: Found, cover: Entry?) = SongRow(folderId = folder.id, path = f.path).apply {
        place(f, cover)
        title = f.entry.name.substringBeforeLast('.')
        format = extensionOf(f.entry.name)
        addedAt = now()
        unread = true
    }

    private fun SongRow.place(f: Found, cover: Entry?) {
        uri = f.entry.uri
        dirDocId = f.dirId
        coverUri = cover?.uri
        coverVersion = cover?.let { "${it.size}-${it.modified}" }
    }

    /**
     * Lists new songs at once, before any file is read: by their names, then with what Android's media index knows of them.
     * The scan then reads them like any other.
     */
    private suspend fun addQuick(
        folder: FolderRow, files: List<Found>, folderCovers: Map<String, Entry>, old: MutableMap<String, SongRow>, asked: Boolean, report: FolderReport,
    ) {
        val fresh = files.filter { it.path !in old }
        if (fresh.isEmpty()) return
        val since = SystemClock.elapsedRealtime()
        val made = fresh.map { newRow(folder, it, folderCovers[it.dirId]) }
        db.transaction {
            for (r in made) db.put(r)
        }
        for (r in made) {
            rows[r.id] = r
            old[r.path] = r
        }
        publishSongs()
        report.rowsMs = SystemClock.elapsedRealtime() - since

        val before = SystemClock.elapsedRealtime()
        val tree = Uri.parse(folder.uri)
        val answer = withContext(Dispatchers.IO) { index.songs(tree, folder.docId, asked && prefs.getBoolean("media_asked", false)) }
        report.indexMs = SystemClock.elapsedRealtime() - before
        val known = answer.rows.associateBy { indexKey(it.path) }
        var matched = 0
        if (folder.id in folderRows) {
            db.transaction {
                for ((i, r) in made.withIndex()) {
                    val q = known[indexKey(r.path)] ?: continue
                    // still the file the index read: the same size (a card's dates and the index's may be hours apart)
                    if (q.size != fresh[i].entry.size) continue
                    matched++
                    if (rows[r.id] !== r || !r.unread) continue // read meanwhile: the file knows better
                    fun text(s: String?) = s?.takeIf { it.isNotEmpty() && it != "<unknown>" }
                    r.title = text(q.title) ?: r.title
                    r.artist = text(q.artist) ?: text(q.albumArtist) ?: "Unknown Artist"
                    r.albumArtist = text(q.albumArtist) ?: r.artist
                    r.album = text(q.album) ?: r.album
                    r.year = q.year.takeIf { it > 0 }
                    r.trackNo = (q.track % 1000).takeIf { it > 0 }
                    r.discNo = (q.track / 1000).takeIf { it > 0 }
                    r.duration = q.durationMs / 1000.0
                    db.put(r)
                }
            }
            publishSongs()
        }
        report.index = FolderReport.Index(answer.state, answer.rows.size, matched)
    }

    /** Stores what was read of one file. `result` null: it has not changed. */
    private fun keep(folder: FolderRow, f: Found, was: SongRow?, result: Result<RawTags?>, cover: Entry?, report: FolderReport) {
        val current = was?.let { rows[it.id] ?: it } // it may have been read or measured while this file was
        val failure = result.exceptionOrNull()
        if (failure != null) {
            if (current != null && current.unread) {
                current.unreadable = true
                db.put(current)
            }
            val said = "${f.path}: ${failure.message ?: failure.javaClass.simpleName}"
            report.failed.add(said)
            if (scanFlow.value.error == null) scanFlow.value = scanFlow.value.copy(error = said)
            return
        }
        val raw = result.getOrNull()
        if (current != null && (raw == null || sameFile(current, f.entry))) {
            report.unchanged++
            val before = current.copy()
            current.place(f, cover)
            if (before != current) db.put(current)
            return
        }
        report.read++
        val row = read(folder, f, current, raw!!, cover)
        db.transaction {
            // a changed file is a new song for what was measured and looked up
            if (current != null && !current.unread) db.deleteBlobs(current.id)
            db.put(row)
        }
        rows[row.id] = row
        ownLyrics.remove(row.id)
    }

    /** The row of a file whose tags were just read. What is the user's (plays, when it was added) stays. */
    private fun read(folder: FolderRow, f: Found, was: SongRow?, raw: RawTags, cover: Entry?): SongRow {
        val ext = extensionOf(f.entry.name)
        val tags = tagsOf(raw, f.entry.name.substringBeforeLast('.'), ext)
        return SongRow(id = was?.id ?: 0, folderId = folder.id, path = f.path).apply {
            place(f, cover)
            size = f.entry.size
            mtime = f.entry.modified
            title = tags.title
            artist = tags.artist
            albumArtist = tags.albumArtist
            album = tags.album
            trackNo = tags.trackNo
            discNo = tags.discNo
            year = tags.year
            genre = tags.genre
            composer = tags.composer
            duration = tags.durationSec
            trackGain = tags.trackGainDb
            albumGain = tags.albumGainDb
            trackPeak = tags.trackPeak
            channels = tags.channels
            sampleRate = tags.sampleRate
            bits = tags.bits
            picture = tags.hasPicture
            format = ext
            spatial = tags.spatial
            if (tags.loudnessLufs != null) {
                loudness = tags.loudnessLufs
                trackGain = Math.round((-18 - tags.loudnessLufs) * 100) / 100.0
                peakDb = tags.truePeakDb
                measured = true
            }
            addedAt = was?.addedAt ?: now()
            plays = was?.plays ?: 0
            playedAt = was?.playedAt
        }
    }

    override suspend fun ensureRead(songId: Long): Song? = onDb {
        val row = rows[songId] ?: return@onDb null
        if (row.unread) {
            reading.getOrPut(songId) {
                work.async {
                    try {
                        readOne(songId)
                    } finally {
                        reading.remove(songId)
                    }
                }
            }.await()
        }
        rows[songId]?.let(::public)
    }

    private suspend fun readOne(id: Long) {
        val was = rows[id] ?: return
        val result = withContext(Dispatchers.IO) { readFile(was.uri, was.format) }
        val row = rows[id] ?: return
        val folder = folderRows[row.folderId] ?: return
        if (!row.unread) return
        val raw = result.getOrNull()
        if (raw == null) {
            row.unreadable = true
            db.put(row)
            return
        }
        // the listing's size and date are what a scan compares; ask the folder for them
        val entry = withContext(Dispatchers.IO) {
            try {
                if (folder.uri == SINGLES_URI) source.stat(Uri.parse(row.uri))
                else source.list(Uri.parse(folder.uri), row.dirDocId).firstOrNull { it.uri == row.uri }
            } catch (e: Exception) {
                null
            }
        } ?: return
        val now = rows[id]?.takeIf { it.unread } ?: return
        val cover = now.coverUri?.let { Entry("", it, "", false, 0, 0) }
        val fresh = read(folder, Found(now.path, entry, now.dirDocId), now, raw, cover)
        fresh.coverVersion = now.coverVersion
        db.put(fresh)
        rows[id] = fresh
        publishSong(fresh)
    }

    // ---------- playlists ----------
    private suspend fun <T> onDb(block: suspend () -> T): T = withContext(dbThread) {
        loaded.join()
        block()
    }

    private fun keepPlaylist(p: Playlist): Playlist {
        val kept = db.put(p)
        lists[kept.id] = kept
        publishPlaylists()
        return kept
    }

    private fun known(ids: List<Long>) = ids.filter { it in rows }

    override suspend fun createPlaylist(name: String): Playlist = onDb { keepPlaylist(Playlist(0, name, emptyList())) }

    override suspend fun renamePlaylist(id: Long, name: String) = onDb {
        lists[id]?.let { keepPlaylist(it.copy(name = name)) }
        Unit
    }

    override suspend fun setPlaylistSongs(id: Long, songIds: List<Long>) = onDb {
        lists[id]?.let { keepPlaylist(it.copy(songIds = known(songIds))) }
        Unit
    }

    override suspend fun deletePlaylist(id: Long) = onDb {
        lists.remove(id)
        db.deletePlaylist(id)
        publishPlaylists()
    }

    override suspend fun toggleLiked(songIds: List<Long>) = onDb {
        val liked = lists.values.firstOrNull { it.name == LIKED } ?: keepPlaylist(Playlist(0, LIKED, emptyList()))
        val have = liked.songIds.toHashSet()
        val next = if (songIds.all { it in have }) liked.songIds.filterNot { it in songIds } else liked.songIds + known(songIds).filterNot { it in have }.distinct()
        keepPlaylist(liked.copy(songIds = next))
        Unit
    }

    // ---------- what playing and measuring find ----------
    private fun change(songId: Long, edit: (SongRow) -> Unit) {
        val row = rows[songId] ?: return
        edit(row)
        db.put(row)
        publishSong(row)
    }

    override suspend fun recordPlay(songId: Long) = onDb {
        change(songId) {
            it.plays++
            it.playedAt = now()
        }
    }

    override suspend fun setPlays(songId: Long, plays: Int) = onDb {
        change(songId) { it.plays = plays }
    }

    override suspend fun saveMeasurement(songId: Long, m: Measurement) = onDb {
        change(songId) { r ->
            m.channels?.let { r.channels = it }
            m.sampleRate?.let { r.sampleRate = it }
            m.durationSec?.takeIf { it > 0 }?.let { r.duration = it }
            // a gain that is there stays, but an Atmos song's counts only for the render it was measured in
            if (m.trackGainDb != null && (r.trackGain == null || (r.spatial && m.spatialRender != null && r.spatialRender != m.spatialRender))) {
                r.trackGain = m.trackGainDb
                r.loudness = m.loudnessLufs
                r.spatialRender = m.spatialRender
                m.peakDb?.let { r.peakDb = it }
                r.measured = true
            } else if (m.peakDb != null && r.spatialRender == m.spatialRender) {
                r.peakDb = m.peakDb
            }
        }
    }

    private fun target(r: SongRow): TagTarget? {
        val folder = folderRows[r.folderId] ?: return null
        val gain = r.trackGain ?: return null
        // only what was measured here; an Atmos song's level is that of one render, so it has no tag
        if (!r.measured || r.spatial || r.unread) return null
        return TagTarget(
            r.id, r.path.substringAfterLast('/'), folder.uri, folder.name, folder.uri == SINGLES_URI, r.dirDocId, r.uri,
            r.size, r.mtime, gain, r.loudness, r.peakDb, r.channels,
        )
    }

    // the mark goes with the blobs when a file changes, so a changed file is looked at again
    override suspend fun tagTargets(): List<TagTarget> = onDb { rows.values.mapNotNull(::target).filter { db.blob(it.songId, "tagged") == null } }

    override suspend fun rewriteFile(songId: Long, write: suspend (TagTarget) -> Rewrite): Rewrite? {
        loaded.join()
        return scanLock.withLock {
            val target = onDb { rows[songId]?.let(::target) } ?: return@withLock null
            val result = write(target)
            val now = (result as? Rewrite.Done)?.let { done -> withContext(Dispatchers.IO) { runCatching { source.stat(Uri.parse(done.uri)) }.getOrNull() } }
            onDb {
                val row = rows[songId] ?: return@onDb
                if (result is Rewrite.Done && now != null) {
                    row.uri = result.uri
                    row.size = now.size
                    row.mtime = now.modified
                    db.put(row)
                    publishSong(row)
                }
                if (result !is Rewrite.Retry) db.putBlob(songId, "tagged", ByteArray(0))
            }
            result
        }
    }

    override suspend fun loudnessProfile(songId: Long): String? = onDb { db.blob(songId, "profile")?.toString(Charsets.UTF_8) }

    override suspend fun saveLoudnessProfile(songId: Long, json: String) = onDb {
        if (songId in rows) {
            db.putBlob(songId, "profile", json.toByteArray())
            val peak = try {
                JSONObject(json).optDouble("maxTruePeakDb").takeIf { it.isFinite() }
            } catch (e: JSONException) {
                null
            }
            change(songId) { it.profilePeakDb = peak }
        }
    }

    override suspend fun waveform(songId: Long): ByteArray? = onDb { db.blob(songId, "wave") }

    override suspend fun saveWaveform(songId: Long, levels: ByteArray) = onDb {
        if (songId in rows) db.putBlob(songId, "wave", levels)
    }

    // ---------- covers and lyrics ----------
    override suspend fun cover(song: Song, px: Int): Bitmap? {
        // not through the database's thread: a scan keeps it busy, and covers must not wait for that
        val ref = coverRefs[song.id] ?: onDb { rows[song.id]?.let(::coverRef) } ?: return null
        return covers.cover(ref, px)
    }

    override fun coverNow(song: Song, px: Int): Bitmap? = coverRefs[song.id]?.let { covers.peek(it, px) }

    /** Makes the thumbnails of every song in the background, one at a time, so lists show them at once. */
    private fun prepareCovers() {
        preparing?.cancel()
        preparing = work.launch(Dispatchers.IO) {
            java.io.File(context.cacheDir, "covers").deleteRecursively() // the old cache, one picture per song
            for (ref in coverRefs.values.toList()) covers.prepare(ref)
        }
    }

    /** Throws when only lrclib.net could have them and it cannot be reached. */
    override suspend fun lyrics(song: Song, web: Boolean): Lyrics? = onDb {
        val row = rows[song.id] ?: return@onDb null
        val folder = folderRows[row.folderId] ?: return@onDb null
        val local = if (row.id in ownLyrics) ownLyrics[row.id] else if (folder.uri == SINGLES_URI) {
            // nothing lies beside a single file that the app may read
            val copy = row.copy()
            withContext(Dispatchers.IO) { insideSong(copy) }.also { if (it != null) ownLyrics[row.id] = it }
        } else {
            val tree = Uri.parse(folder.uri)
            val open = source.allowed(tree) // without access, nothing is remembered
            val copy = row.copy()
            val found = withContext(Dispatchers.IO) { if (open) besideSong(tree, copy) ?: insideSong(copy) else null }
            if (open) ownLyrics[row.id] = found
            found
        }
        if (local?.synced == true || !web) return@onDb local
        var text = row.webLyrics
        // romaji kept from before Japanese was asked for gets one more look
        val again = text != null && isRomaji(text) && db.blob(row.id, "lyrics2") == null
        if (again) {
            val asked = row.copy()
            val better = try {
                withContext(Dispatchers.IO) { searchLrclib(http, asked.title, asked.artist, asked.album, asked.duration) }
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                null // another time
            }
            if (better != null) {
                db.putBlob(row.id, "lyrics2", ByteArray(0))
                if (isJapaneseText(better)) {
                    change(row.id) { it.webLyrics = better }
                    text = better
                }
            }
        }
        if (text == null) {
            if (now() - row.webMiss < ASK_AGAIN_MS) return@onDb local
            val asked = row.copy()
            text = try {
                withContext(Dispatchers.IO) { searchLrclib(http, asked.title, asked.artist, asked.album, asked.duration) }
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                if (local != null) return@onDb local
                throw IOException("Could not reach lrclib.net", e)
            }
            change(row.id) { if (text == null) it.webMiss = now() else it.webLyrics = text }
            if (text != null) db.putBlob(row.id, "lyrics2", ByteArray(0))
            if (text == null) return@onDb local
        }
        val found = parseLyrics(text, "web")
        // the file's own go first unless the web has them in time, and never romaji instead of the file's Japanese
        val own = local != null && (found?.synced != true || isRomaji(text) && local.lines.any { hasJapanese(it.text) })
        if (own) local else found
    }

    /** The lyrics file next to a song. */
    private fun besideSong(tree: Uri, row: SongRow): Lyrics? = try {
        val name = row.path.substringAfterLast('/').substringBeforeLast('.')
        val files = source.list(tree, row.dirDocId).filterNot { it.dir }
        listOf("lrc", "txt").firstNotNullOfOrNull { ext ->
            val file = files.firstOrNull { it.name.equals("$name.$ext", ignoreCase = true) && it.size < 1 shl 20 }
            file?.let {
                android.os.ParcelFileDescriptor.AutoCloseInputStream(source.open(Uri.parse(it.uri))).use { input ->
                    parseLyrics(input.readBytes().toString(Charsets.UTF_8), "file")
                }
            }
        }
    } catch (e: Exception) {
        null
    }

    private fun insideSong(row: SongRow): Lyrics? = try {
        if (row.format in RAW_EAC3_EXTENSIONS) null
        else embeddedLyrics(source.open(Uri.parse(row.uri)).asSource { probeLyrics(it, row.format) })
    } catch (e: Exception) {
        null
    }
}
