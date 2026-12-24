// The picked music folder for the server, through the Storage Access Framework (the old SyncPlugin.java's Saf).
package app.dreepy.player.sync

import android.content.ContentResolver
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import java.io.FileNotFoundException
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream

private class Doc(
    val id: String, private val label: String, private val folder: Boolean, private val length: Long, override val modified: Long = 0,
) : Stamped {
    override fun name() = label
    override fun dir() = folder
    override fun size() = length
}

class SafTree(private val resolver: ContentResolver, private val tree: Uri, private val canWrite: Boolean) : SyncServer.Tree {
    private val rootId = DocumentsContract.getTreeDocumentId(tree)

    private fun uri(n: SyncServer.Tree.Node): Uri = DocumentsContract.buildDocumentUriUsingTree(tree, (n as Doc).id)

    override fun root(): SyncServer.Tree.Node = Doc(rootId, "", true, 0)

    override fun list(dir: SyncServer.Tree.Node): List<SyncServer.Tree.Node> {
        val columns = arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED)
        val cursor = resolver.query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, (dir as Doc).id), columns, null, null, null)
            ?: throw IOException("could not read the folder")
        return cursor.use { c ->
            buildList {
                while (c.moveToNext()) {
                    add(Doc(c.getString(0), c.getString(1) ?: "", Document.MIME_TYPE_DIR == c.getString(2), c.getLong(3), c.getLong(4)))
                }
            }
        }
    }

    private fun make(dir: SyncServer.Tree.Node, mime: String, name: String): SyncServer.Tree.Node {
        val made = DocumentsContract.createDocument(resolver, uri(dir), mime, name) ?: throw IOException("could not make $name")
        return named(made, name, mime == Document.MIME_TYPE_DIR)
    }

    /** The storage may give another name than asked (a "(1)"): that is not the file that was meant. */
    private fun named(made: Uri, name: String, dir: Boolean): SyncServer.Tree.Node {
        resolver.query(made, arrayOf(Document.COLUMN_DISPLAY_NAME), null, null, null).use { c ->
            if (c == null || !c.moveToFirst() || name != c.getString(0)) throw IOException("the storage would not use the name $name")
        }
        return Doc(DocumentsContract.getDocumentId(made), name, dir, 0)
    }

    override fun mkdir(dir: SyncServer.Tree.Node, name: String) = make(dir, Document.MIME_TYPE_DIR, name)

    // this type adds no extension of its own
    override fun create(dir: SyncServer.Tree.Node, name: String) = make(dir, "application/octet-stream", name)

    override fun read(file: SyncServer.Tree.Node): InputStream = resolver.openInputStream(uri(file)) ?: throw FileNotFoundException(file.name())

    override fun write(file: SyncServer.Tree.Node): OutputStream = resolver.openOutputStream(uri(file), "w") ?: throw FileNotFoundException(file.name())

    override fun rename(dir: SyncServer.Tree.Node, file: SyncServer.Tree.Node, name: String): SyncServer.Tree.Node {
        val to = DocumentsContract.renameDocument(resolver, uri(file), name)
        return named(to ?: uri(file), name, false)
    }

    override fun delete(file: SyncServer.Tree.Node) {
        if (!DocumentsContract.deleteDocument(resolver, uri(file))) throw IOException("could not remove ${file.name()}")
    }

    override fun writable() = canWrite
}
