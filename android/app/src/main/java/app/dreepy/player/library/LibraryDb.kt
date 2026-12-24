package app.dreepy.player.library

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

internal data class FolderRow(
    var id: Long = 0, val uri: String, var name: String, val docId: String,
    /** A scan of it has not finished: the next start goes on with it. */
    var scanning: Boolean = false,
)

internal data class SongRow(
    var id: Long = 0,
    val folderId: Long,
    /** Path inside the folder. */
    val path: String,
    var uri: String = "",
    var dirDocId: String = "",
    var size: Long = 0,
    var mtime: Long = 0,
    var title: String = "",
    var artist: String = "Unknown Artist",
    var albumArtist: String = "Unknown Artist",
    var album: String = "Unknown Album",
    var trackNo: Int? = null,
    var discNo: Int? = null,
    var year: Int? = null,
    var genre: String? = null,
    var composer: String? = null,
    var duration: Double = 0.0,
    var trackGain: Double? = null,
    var albumGain: Double? = null,
    var loudness: Double? = null,
    var trackPeak: Double? = null,
    var peakDb: Double? = null,
    var profilePeakDb: Double? = null,
    /** The gain was measured here, not taken from tags. */
    var measured: Boolean = false,
    var channels: Int? = null,
    var sampleRate: Int? = null,
    var bits: Int? = null,
    /** The file holds a picture; null until it was read. */
    var picture: Boolean? = null,
    /** The folder's cover file, if it has one. */
    var coverUri: String? = null,
    var coverVersion: String? = null,
    var format: String = "",
    var addedAt: Long = 0,
    var plays: Int = 0,
    var playedAt: Long? = null,
    var spatial: Boolean = false,
    var spatialRender: String? = null,
    /** Listed by name; the file has not been read yet. */
    var unread: Boolean = false,
    /** And it could not be: a launch does not try again by itself. */
    var unreadable: Boolean = false,
    /** The text lrclib.net gave. */
    var webLyrics: String? = null,
    /** When it had none: asked again after a week. */
    var webMiss: Long = 0,
)

/** The library on disk. Every call is made from the library's one database thread. */
internal class LibraryDb(context: Context, name: String?) : SQLiteOpenHelper(context, name, null, 1) {

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE folders (id INTEGER PRIMARY KEY AUTOINCREMENT, uri TEXT NOT NULL, name TEXT NOT NULL, doc_id TEXT NOT NULL, scanning INTEGER NOT NULL)")
        db.execSQL(
            "CREATE TABLE songs (id INTEGER PRIMARY KEY AUTOINCREMENT, folder_id INTEGER NOT NULL, path TEXT NOT NULL, uri TEXT, dir_doc_id TEXT, " +
                "size INTEGER, mtime INTEGER, title TEXT, artist TEXT, album_artist TEXT, album TEXT, track_no INTEGER, disc_no INTEGER, year INTEGER, " +
                "genre TEXT, composer TEXT, duration REAL, track_gain REAL, album_gain REAL, loudness REAL, track_peak REAL, peak_db REAL, " +
                "profile_peak_db REAL, measured INTEGER, channels INTEGER, sample_rate INTEGER, bits INTEGER, picture INTEGER, cover_uri TEXT, " +
                "cover_version TEXT, format TEXT, added_at INTEGER, plays INTEGER, played_at INTEGER, spatial INTEGER, spatial_render TEXT, " +
                "unread INTEGER, unreadable INTEGER, web_lyrics TEXT, web_miss INTEGER)",
        )
        // what is big and seldom wanted stays out of the song rows
        db.execSQL("CREATE TABLE blobs (song_id INTEGER NOT NULL, kind TEXT NOT NULL, data BLOB NOT NULL, PRIMARY KEY (song_id, kind))")
        db.execSQL("CREATE TABLE playlists (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, songs TEXT NOT NULL)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit

    fun <T> transaction(block: () -> T): T {
        val db = writableDatabase
        db.beginTransaction()
        try {
            val out = block()
            db.setTransactionSuccessful()
            return out
        } finally {
            db.endTransaction()
        }
    }

    // ---------- folders ----------
    fun folders(): List<FolderRow> = readAll("folders") {
        FolderRow(it.long("id"), it.text("uri")!!, it.text("name")!!, it.text("doc_id")!!, it.bool("scanning"))
    }

    fun put(f: FolderRow) {
        val v = ContentValues().apply {
            put("uri", f.uri)
            put("name", f.name)
            put("doc_id", f.docId)
            put("scanning", f.scanning)
        }
        if (f.id == 0L) f.id = writableDatabase.insertOrThrow("folders", null, v)
        else writableDatabase.update("folders", v, "id = ?", arrayOf(f.id.toString()))
    }

    fun deleteFolder(id: Long) {
        transaction {
            val args = arrayOf(id.toString())
            writableDatabase.delete("blobs", "song_id IN (SELECT id FROM songs WHERE folder_id = ?)", args)
            writableDatabase.delete("songs", "folder_id = ?", args)
            writableDatabase.delete("folders", "id = ?", args)
        }
    }

    // ---------- songs ----------
    fun songs(): List<SongRow> = readAll("songs") { c ->
        SongRow(c.long("id"), c.long("folder_id"), c.text("path")!!).apply {
            uri = c.text("uri") ?: ""
            dirDocId = c.text("dir_doc_id") ?: ""
            size = c.long("size")
            mtime = c.long("mtime")
            title = c.text("title") ?: ""
            artist = c.text("artist") ?: ""
            albumArtist = c.text("album_artist") ?: ""
            album = c.text("album") ?: ""
            trackNo = c.intOrNull("track_no")
            discNo = c.intOrNull("disc_no")
            year = c.intOrNull("year")
            genre = c.text("genre")
            composer = c.text("composer")
            duration = c.real("duration") ?: 0.0
            trackGain = c.real("track_gain")
            albumGain = c.real("album_gain")
            loudness = c.real("loudness")
            trackPeak = c.real("track_peak")
            peakDb = c.real("peak_db")
            profilePeakDb = c.real("profile_peak_db")
            measured = c.bool("measured")
            channels = c.intOrNull("channels")
            sampleRate = c.intOrNull("sample_rate")
            bits = c.intOrNull("bits")
            picture = c.intOrNull("picture")?.let { it != 0 }
            coverUri = c.text("cover_uri")
            coverVersion = c.text("cover_version")
            format = c.text("format") ?: ""
            addedAt = c.long("added_at")
            plays = c.intOrNull("plays") ?: 0
            playedAt = c.long("played_at").takeIf { it > 0 }
            spatial = c.bool("spatial")
            spatialRender = c.text("spatial_render")
            unread = c.bool("unread")
            unreadable = c.bool("unreadable")
            webLyrics = c.text("web_lyrics")
            webMiss = c.long("web_miss")
        }
    }

    /** Inserts a new row (and gives it its id) or writes the row over the stored one. */
    fun put(s: SongRow) {
        val v = ContentValues().apply {
            put("folder_id", s.folderId)
            put("path", s.path)
            put("uri", s.uri)
            put("dir_doc_id", s.dirDocId)
            put("size", s.size)
            put("mtime", s.mtime)
            put("title", s.title)
            put("artist", s.artist)
            put("album_artist", s.albumArtist)
            put("album", s.album)
            put("track_no", s.trackNo)
            put("disc_no", s.discNo)
            put("year", s.year)
            put("genre", s.genre)
            put("composer", s.composer)
            put("duration", s.duration)
            put("track_gain", s.trackGain)
            put("album_gain", s.albumGain)
            put("loudness", s.loudness)
            put("track_peak", s.trackPeak)
            put("peak_db", s.peakDb)
            put("profile_peak_db", s.profilePeakDb)
            put("measured", s.measured)
            put("channels", s.channels)
            put("sample_rate", s.sampleRate)
            put("bits", s.bits)
            put("picture", s.picture?.let { if (it) 1 else 0 })
            put("cover_uri", s.coverUri)
            put("cover_version", s.coverVersion)
            put("format", s.format)
            put("added_at", s.addedAt)
            put("plays", s.plays)
            put("played_at", s.playedAt)
            put("spatial", s.spatial)
            put("spatial_render", s.spatialRender)
            put("unread", s.unread)
            put("unreadable", s.unreadable)
            put("web_lyrics", s.webLyrics)
            put("web_miss", s.webMiss)
        }
        if (s.id == 0L) s.id = writableDatabase.insertOrThrow("songs", null, v)
        else writableDatabase.update("songs", v, "id = ?", arrayOf(s.id.toString()))
    }

    fun deleteSong(id: Long) {
        writableDatabase.delete("songs", "id = ?", arrayOf(id.toString()))
        deleteBlobs(id)
    }

    // ---------- blobs ----------
    fun blob(songId: Long, kind: String): ByteArray? =
        readableDatabase.query("blobs", arrayOf("data"), "song_id = ? AND kind = ?", arrayOf(songId.toString(), kind), null, null, null)
            .use { if (it.moveToFirst()) it.getBlob(0) else null }

    fun putBlob(songId: Long, kind: String, data: ByteArray) {
        val v = ContentValues().apply {
            put("song_id", songId)
            put("kind", kind)
            put("data", data)
        }
        writableDatabase.replaceOrThrow("blobs", null, v)
    }

    fun deleteBlobs(songId: Long) {
        writableDatabase.delete("blobs", "song_id = ?", arrayOf(songId.toString()))
    }

    // ---------- playlists ----------
    fun playlists(): List<Playlist> = readAll("playlists") { c ->
        Playlist(c.long("id"), c.text("name")!!, c.text("songs")!!.split(',').mapNotNull { it.toLongOrNull() })
    }

    /** `id` 0: a new one; returns it with its id. */
    fun put(p: Playlist): Playlist {
        val v = ContentValues().apply {
            put("name", p.name)
            put("songs", p.songIds.joinToString(","))
        }
        if (p.id == 0L) return p.copy(id = writableDatabase.insertOrThrow("playlists", null, v))
        writableDatabase.update("playlists", v, "id = ?", arrayOf(p.id.toString()))
        return p
    }

    fun deletePlaylist(id: Long) {
        writableDatabase.delete("playlists", "id = ?", arrayOf(id.toString()))
    }

    private fun <T> readAll(table: String, row: (Cursor) -> T): List<T> =
        readableDatabase.query(table, null, null, null, null, null, "id").use { c ->
            buildList { while (c.moveToNext()) add(row(c)) }
        }

    private fun Cursor.at(name: String) = getColumnIndexOrThrow(name)
    private fun Cursor.long(name: String) = getLong(at(name))
    private fun Cursor.text(name: String): String? = at(name).let { if (isNull(it)) null else getString(it) }
    private fun Cursor.real(name: String): Double? = at(name).let { if (isNull(it)) null else getDouble(it) }
    private fun Cursor.intOrNull(name: String): Int? = at(name).let { if (isNull(it)) null else getInt(it) }
    private fun Cursor.bool(name: String) = long(name) != 0L
}
