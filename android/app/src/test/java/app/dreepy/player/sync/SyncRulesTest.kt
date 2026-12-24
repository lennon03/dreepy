package app.dreepy.player.sync

import app.dreepy.player.library.LIKED
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.nio.file.Files

/** The phone's part of web/core/sync/plan.test.ts, and the folder listing. Robolectric only for org.json. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class SyncRulesTest {
    @Test
    fun whatMayBeWritten() {
        for (p in listOf("a.mp3", "A/B c/01 - x (1).flac", "Sigur Rós/( )/x.ogg")) assertTrue(p, safePath(p))
        val bad = listOf(
            "", "/a.mp3", "../a.mp3", "a/../b.mp3", "a/./b.mp3", "a//b.mp3", "a\\b.mp3", "c:/a.mp3", "a?.mp3", "a\u0000.mp3", "x/.hidden.mp3",
            ".dreepy-1.part", "a /b.mp3", "con.mp3", "x".repeat(250) + ".mp3",
        )
        for (p in bad) assertFalse(p, safePath(p))
    }

    @Test
    fun kindsAndFamilies() {
        assertEquals(
            listOf(FileKind.SONG, FileKind.LYRICS, FileKind.COVER, FileKind.COVER, null, null),
            listOf("a.FLAC", "a.lrc", "x/Cover.jpg", "x/cover (web).png", "x/holiday.jpg", "run.exe").map(::kindOf),
        )
        assertEquals(family("a/song.FLAC"), family("A/Song (phone 2).flac"))
        assertFalse(family("a/song.mp3") == family("a/song.flac"))
        assertEquals(key("é.mp3"), key("É.mp3"))
    }

    @Test
    fun changesFromTheOtherSideAreCleaned() {
        val ops = cleanOps(
            JSONArray(
                """[{"op":"create","name":"A","songs":["../x.mp3","a.mp3",5]},{"op":"add","name":"$LIKED","songs":["b.mp3"]},
                   {"op":"set","name":"$LIKED","songs":[],"over":[]},{"op":"delete","name":"B","songs":[]},{"op":"add","name":" "},
                   {"op":"set","name":"${"n".repeat(300)}","songs":[],"over":["a.mp3"]},{"op":"add","name":7},null,"x"]""",
            ),
        )
        assertEquals(
            listOf(ListOp("create", "A", listOf("a.mp3")), ListOp("add", LIKED, listOf("b.mp3")), ListOp("set", "n".repeat(200), emptyList(), listOf("a.mp3"))),
            ops,
        )
        assertEquals(emptyList<ListOp>(), cleanOps(null))
    }

    @Test
    fun playlistOps() {
        val paths = listOf("1.mp3", "2.mp3", "single.mp3")
        val pathOf = { id: Long -> if (id == 2L) null else paths.getOrNull(id.toInt()) }
        val idOf = { p: String -> paths.indexOf(p).takeIf { it >= 0 }?.toLong() }
        // "use the other's" keeps songs the other side cannot have
        assertEquals(listOf(1L, 2L), applyOp(listOf(0, 2), ListOp("set", "d", listOf("2.mp3"), listOf("1.mp3", "2.mp3")), pathOf, idOf))
        assertEquals(listOf(0L, 1L), applyOp(listOf(0), ListOp("add", "d", listOf("1.mp3", "2.mp3", "gone.mp3")), pathOf, idOf))
        assertEquals(listOf(1L), applyOp(emptyList(), ListOp("create", "d", listOf("2.mp3")), pathOf, idOf))
    }

    @Test
    fun listsAndFingerprints() {
        val root = Files.createTempDirectory("dreepy-sync").toFile()
        try {
            fun put(path: String, data: ByteArray) = File(root, path).also { it.parentFile!!.mkdirs() }.writeBytes(data)
            put("A/song.flac", ByteArray(10))
            put("A/song.lrc", ByteArray(1))
            put("A/notes.txt", ByteArray(1))
            put("A/cover.jpg", ByteArray(1))
            put("A/holiday.jpg", ByteArray(1))
            put(".hidden/x.mp3", ByteArray(1))
            put("A/.dreepy-1.part", ByteArray(1))
            val big = ByteArray(200_000) { (it * 31 % 251).toByte() }
            put("big.mp3", big)
            val tree = DiskTree(root)
            val files = listFiles(tree)
            assertEquals(setOf("A/song.flac", "A/song.lrc", "A/cover.jpg", "big.mp3"), files.map { it.path }.toSet())
            val f = files.first { it.path == "big.mp3" }
            assertEquals(200_000L, f.size)
            // the three samples, as web/core/sync/files.ts takes them (also checked against it in WebsiteSyncTest)
            val sample = 64 * 1024
            val parts = big.copyOfRange(0, sample) + big.copyOfRange((big.size - sample) / 2, (big.size - sample) / 2 + sample) +
                big.copyOfRange(big.size - sample, big.size)
            val want = java.security.MessageDigest.getInstance("SHA-256").digest(parts).take(16).joinToString("") { "%02x".format(it) }
            assertEquals(want, fingerprint(tree, f))
            assertNull(files.firstOrNull { it.path.endsWith("notes.txt") })
        } finally {
            root.deleteRecursively()
        }
    }
}
