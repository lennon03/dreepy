package app.dreepy.player.sync

import android.net.Uri
import android.os.ParcelFileDescriptor
import app.dreepy.player.library.Entry
import app.dreepy.player.library.IndexAnswer
import app.dreepy.player.library.MusicSource
import app.dreepy.player.library.PickedFolder
import app.dreepy.player.library.SongIndex
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.nio.file.Files
import java.nio.file.StandardCopyOption

/** A folder on disk for the server, as android/sync-harness/Harness.java has it. */
class DiskTree(private val root: File, private val canWrite: Boolean = true) : SyncServer.Tree {
    private class Node(val file: File) : Stamped {
        override fun name(): String = file.name
        override fun dir() = file.isDirectory
        override fun size() = file.length()
        override val modified get() = file.lastModified()
    }

    private fun file(n: SyncServer.Tree.Node) = (n as Node).file
    override fun root(): SyncServer.Tree.Node = Node(root)
    override fun list(dir: SyncServer.Tree.Node): List<SyncServer.Tree.Node> = file(dir).listFiles().orEmpty().sortedBy { it.name }.map(::Node)
    override fun mkdir(dir: SyncServer.Tree.Node, name: String): SyncServer.Tree.Node =
        Node(File(file(dir), name).also { if (!it.mkdir()) throw IOException("could not make $name") })

    override fun create(dir: SyncServer.Tree.Node, name: String): SyncServer.Tree.Node =
        Node(File(file(dir), name).also { if (!it.createNewFile()) throw IOException("could not make $name") })

    override fun read(file: SyncServer.Tree.Node): InputStream = FileInputStream(file(file))
    override fun write(file: SyncServer.Tree.Node): OutputStream = FileOutputStream(file(file))
    override fun rename(dir: SyncServer.Tree.Node, file: SyncServer.Tree.Node, name: String): SyncServer.Tree.Node {
        val to = File(file(dir), name)
        if (to.exists()) throw IOException("$name exists")
        Files.move(file(file).toPath(), to.toPath(), StandardCopyOption.ATOMIC_MOVE)
        return Node(to)
    }

    override fun delete(file: SyncServer.Tree.Node) = Files.delete(file(file).toPath())
    override fun writable() = canWrite
}

/** The same folder as the library's picked tree; document ids are paths inside it. */
class DiskSource(private val root: File) : MusicSource {
    var granted = false
    override fun take(tree: Uri): PickedFolder {
        granted = true
        return PickedFolder("", "Music")
    }

    override fun release(tree: Uri) = Unit
    override fun allowed(tree: Uri) = granted
    override fun uriOf(tree: Uri, id: String): Uri = Uri.fromFile(File(root, id))
    override fun list(tree: Uri, id: String): List<Entry> = (File(root, id).listFiles() ?: throw IOException("no folder")).sortedBy { it.name }.map {
        Entry(if (id.isEmpty()) it.name else "$id/${it.name}", Uri.fromFile(it).toString(), it.name, it.isDirectory, it.length(), it.lastModified())
    }

    override fun takeFile(uri: Uri) = true
    override fun releaseFile(uri: Uri) {}
    override fun stat(uri: Uri): Entry? = File(uri.path!!).takeIf { it.isFile }
        ?.let { Entry(it.path, uri.toString(), it.name, false, it.length(), it.lastModified()) }
    override fun open(uri: Uri): ParcelFileDescriptor = ParcelFileDescriptor.open(File(uri.path!!), ParcelFileDescriptor.MODE_READ_ONLY)
}

object NoIndex : SongIndex {
    override fun missingPermission(): String? = null
    override fun songs(tree: Uri, id: String, asked: Boolean) = IndexAnswer(emptyList(), "no-path")
}
