package app.dreepy.player.ui.sound

import android.content.Context
import app.dreepy.core.CurveData
import app.dreepy.core.CurvePoint
import app.dreepy.core.builtinCurves
import app.dreepy.core.curveId
import app.dreepy.core.parseCurveText
import java.io.File

/**
 * The frequency responses: the ones built into the core and the imported ones, kept as text files in the app's files
 * (`curves/<id>`: kind, name, then "freq,db" lines).
 */
class CurveStore(context: Context) {
    private val dir = File(context.filesDir, "curves")
    private val builtin by lazy { builtinCurves() }

    fun all(): List<CurveData> = builtin + imported()

    fun imported(): List<CurveData> = dir.listFiles()?.sortedBy { it.name }?.mapNotNull(::read).orEmpty()

    fun get(id: String): CurveData? = builtin.firstOrNull { it.id == id } ?: File(dir, id).takeIf(File::isFile)?.let(::read)

    private fun read(file: File): CurveData? {
        val lines = file.readLines()
        if (lines.size < 3) return null
        val points = lines.drop(2).mapNotNull {
            val (f, db) = it.split(',', limit = 2).takeIf { p -> p.size == 2 } ?: return@mapNotNull null
            CurvePoint(f.toDoubleOrNull() ?: return@mapNotNull null, db.toDoubleOrNull() ?: return@mapNotNull null)
        }
        return CurveData(file.name, lines[1], lines[0], false, points)
    }

    /** An imported file's text. Throws when it holds no points. */
    fun import(name: String, kind: String, text: String): CurveData {
        val points = parseCurveText(text)
        require(points.size >= 2) { "no frequency response found in that file." }
        return add(name, kind, points)
    }

    fun add(name: String, kind: String, points: List<CurvePoint>): CurveData {
        val clean = name.replace('\n', ' ').trim().take(100).ifEmpty { "Curve" }
        val id = curveId(clean, all().map { it.id })
        dir.mkdirs()
        File(dir, id).writeText((listOf(kind, clean) + points.map { "${it.freq},${it.db}" }).joinToString("\n"))
        return CurveData(id, clean, kind, false, points)
    }
}
