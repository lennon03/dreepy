package app.dreepy.player.library

import java.io.File
import java.nio.ByteBuffer
import java.util.concurrent.TimeUnit

/** Music files made with ffmpeg. Tests that need them are skipped where it is missing. */
object Fixtures {
    val able: Boolean by lazy { try { run("ffmpeg", "-version"); true } catch (e: Exception) { false } }

    /** Through a script file: Java would hand non-ASCII arguments over in the machine's locale, which may not be UTF-8. */
    fun run(vararg cmd: String) {
        val script = File.createTempFile("dreepy", ".sh")
        try {
            script.writeText(cmd.joinToString(" ") { "'" + it.replace("'", "'\\''") + "'" })
            val p = ProcessBuilder("sh", script.path).redirectErrorStream(true).start()
            val out = p.inputStream.readBytes().toString(Charsets.UTF_8)
            check(p.waitFor(60, TimeUnit.SECONDS) && p.exitValue() == 0) { "${cmd.joinToString(" ")}\n$out" }
        } finally {
            script.delete()
        }
    }

    /** An ID3v2.3 tag with one frame put before a file that has none (ffmpeg writes no USLT or SYLT). */
    fun id3(file: File, id: String, body: ByteArray) {
        val frame = id.toByteArray() + ByteBuffer.allocate(4).putInt(body.size).array() + byteArrayOf(0, 0) + body
        val n = frame.size
        val head = "ID3".toByteArray() + byteArrayOf(3, 0, 0, (n shr 21 and 127).toByte(), (n shr 14 and 127).toByte(), (n shr 7 and 127).toByte(), (n and 127).toByte())
        file.writeBytes(head + frame + file.readBytes())
    }

    val META = linkedMapOf(
        "title" to "Żółć – 漢字 title", "artist" to "AC Someone", "album_artist" to "Various", "album" to "An Album", "track" to "3/12",
        "disc" to "2", "date" to "2019-05-04", "genre" to "Rock", "composer" to "Some Writer",
        "REPLAYGAIN_TRACK_GAIN" to "-9.12 dB", "REPLAYGAIN_ALBUM_GAIN" to "-8.50 dB", "REPLAYGAIN_TRACK_PEAK" to "0.987",
    )

    fun meta(extra: Map<String, String> = emptyMap()) = (META + extra).flatMap { (k, v) -> listOf("-metadata", "$k=$v") }.toTypedArray()

    fun picture(dir: File): File = File(dir, "pic.jpg").also {
        if (!it.exists()) run("ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=red:s=640x640:d=1", "-frames:v", "1", it.path)
    }

    /** `seconds` of silence, encoded as the name says. */
    fun song(dir: File, name: String, vararg args: String, picture: File? = null, seconds: Int = 12): File {
        val out = File(dir, name)
        out.parentFile!!.mkdirs()
        val cmd = mutableListOf("ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo")
        if (picture != null) cmd += listOf("-i", picture.path, "-map", "0", "-map", "1", "-c:v", "copy", "-disposition:v", "attached_pic")
        cmd += listOf("-t", "$seconds")
        cmd += args
        cmd += out.path
        run(*cmd.toTypedArray())
        return out
    }

    /** A freeform "----" atom, as taggers write ReplayGain into M4A, put at the end of the ilst (the moov is last in the file). */
    fun freeform(file: File, name: String, value: String) {
        val b = file.readBytes()
        fun box(type: String, vararg parts: ByteArray): ByteArray {
            val body = parts.fold(ByteArray(0)) { a, p -> a + p }
            return ByteBuffer.allocate(8).putInt(body.size + 8).put(type.toByteArray(Charsets.ISO_8859_1)).array() + body
        }
        val atom = box(
            "----", box("mean", ByteArray(4), "com.apple.iTunes".toByteArray()), box("name", ByteArray(4), name.toByteArray()),
            box("data", byteArrayOf(0, 0, 0, 1, 0, 0, 0, 0), value.toByteArray()),
        )
        fun find(type: String) = String(b, Charsets.ISO_8859_1).indexOf(type) - 4
        val at = find("ilst")
        val end = at + ByteBuffer.wrap(b, at, 4).int
        for (type in listOf("moov", "udta", "meta", "ilst")) {
            val i = find(type)
            ByteBuffer.wrap(b, i, 4).putInt(ByteBuffer.wrap(b, i, 4).int + atom.size)
        }
        file.writeBytes(b.copyOfRange(0, end) + atom + b.copyOfRange(end, b.size))
    }
}
