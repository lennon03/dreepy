package app.dreepy.player.tags

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import app.dreepy.player.library.Entry
import app.dreepy.player.library.MusicSource
import app.dreepy.player.library.SafSource
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream

/** What writing a song anew asks of the storage (tests give their own). `tree` is the picked folder, `dir` a folder in it. */
interface TagFiles {
    /** Whether Android lets the app write in this picked folder, also after a restart. */
    fun canWrite(tree: String): Boolean
    fun list(tree: String, dir: String): List<Entry>
    fun open(uri: String): InputStream
    /** A new, empty file; its uri. */
    fun create(tree: String, dir: String, name: String): String
    /** The bytes of `from` into an empty file, on the disk when this returns. */
    fun write(uri: String, from: File)
    /** Its uri afterwards. Throws when it did not get exactly this name. */
    fun rename(uri: String, name: String): String
    fun delete(uri: String)
}

/** The Storage Access Framework. */
class SafTagFiles(context: Context, private val source: MusicSource = SafSource(context.applicationContext)) : TagFiles {
    private val resolver = context.applicationContext.contentResolver

    override fun canWrite(tree: String) =
        resolver.persistedUriPermissions.any { it.isWritePermission && it.isReadPermission && it.uri.toString() == tree }

    override fun list(tree: String, dir: String) = source.list(Uri.parse(tree), dir)

    override fun open(uri: String): InputStream = resolver.openInputStream(Uri.parse(uri)) ?: throw IOException("could not open the file")

    override fun create(tree: String, dir: String, name: String): String {
        val parent = DocumentsContract.buildDocumentUriUsingTree(Uri.parse(tree), dir)
        // this type adds no extension of its own
        val made = DocumentsContract.createDocument(resolver, parent, "application/octet-stream", name)
            ?: throw IOException("could not make a file in the folder")
        named(made, name) { delete(made.toString()) }
        return made.toString()
    }

    override fun write(uri: String, from: File) {
        val to = resolver.openFileDescriptor(Uri.parse(uri), "w") ?: throw IOException("could not write the file")
        to.use { fd ->
            FileOutputStream(fd.fileDescriptor).let { out ->
                from.inputStream().use { it.copyTo(out, 1 shl 16) }
                out.flush()
                out.fd.sync()
            }
        }
    }

    override fun rename(uri: String, name: String): String {
        val to = DocumentsContract.renameDocument(resolver, Uri.parse(uri), name) ?: Uri.parse(uri)
        named(to, name) {}
        return to.toString()
    }

    override fun delete(uri: String) {
        if (!DocumentsContract.deleteDocument(resolver, Uri.parse(uri))) throw IOException("could not remove a file")
    }

    /** The storage may give another name than asked (a "(1)"): that is not the file that was meant. */
    private fun named(made: Uri, name: String, otherwise: () -> Unit) {
        val got = resolver.query(made, arrayOf(Document.COLUMN_DISPLAY_NAME), null, null, null)?.use { c -> if (c.moveToFirst()) c.getString(0) else null }
        if (got != name) {
            otherwise()
            throw IOException("the storage would not use the name $name")
        }
    }
}
