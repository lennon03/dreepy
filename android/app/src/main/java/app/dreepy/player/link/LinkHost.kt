package app.dreepy.player.link

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.util.Log
import app.dreepy.player.library.Library
import app.dreepy.player.playback.LibraryMode
import app.dreepy.player.playback.Player
import app.dreepy.player.sound.SoundStore
import app.dreepy.player.sync.SafTree
import app.dreepy.player.wishlist.RemoteWishlist
import java.io.File
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class PairedComputer(val id: String, val name: String, val connected: Boolean)

/** A computer asks to pair: the user compares the number with the one the computer shows. */
data class PairRequest(val name: String, val number: Int)

data class LinkState(
    val enabled: Boolean = true,
    val computers: List<PairedComputer> = emptyList(),
    /** The pairing window is open. */
    val pairing: Boolean = false,
    val request: PairRequest? = null,
    /** "192.168.1.20:47820" while it listens; empty otherwise. */
    val address: String = "",
    /** What last happened that is worth saying. */
    val message: String? = null,
    /** The library folder that new songs from a computer go into; 0: none are taken. */
    val receiveFolder: Long = 0,
)

/**
 * The phone's side of the link for the app: the switch, pairing, the paired computers and "Play on computer". The server
 * itself runs while the switch is on and a computer is paired (or one is being paired), with `LinkService` keeping the app
 * alive.
 */
class LinkHost(
    private val context: Context,
    private val scope: CoroutineScope,
    private val library: Library,
    player: Player,
    sound: SoundStore,
    libraryMode: LibraryMode,
    wishlist: RemoteWishlist,
) {
    private val store by lazy { LinkStore(context) }
    private val app by lazy {
        LinkApp(
            library, player, sound.remote(), libraryMode.state, store, Dispatchers.Main, answered = ::answered,
            wishlist = wishlist, inbox = Inbox(File(context.cacheDir, "inbox"), ::receiveTree, ::arrived),
        )
    }
    private val flow = MutableStateFlow(LinkState())
    val state: StateFlow<LinkState> = flow
    private var server: LinkServer? = null
    private var window: Job? = null
    private var watching: Job? = null

    /** Starts listening if it should; safe to call often. From the front of the app, so the service may start. */
    fun resume() {
        refresh()
        if (!store.enabled || store.all().isEmpty() && !flow.value.pairing) return
        startServer()
        startService()
    }

    fun setEnabled(on: Boolean) {
        store.enabled = on
        if (on) resume() else stop()
        refresh()
    }

    /** Listens for a new computer for two minutes. */
    fun openPairing() {
        store.enabled = true
        flow.update { it.copy(pairing = true, request = null, message = null) }
        startServer()
        if (server == null) {
            flow.update { it.copy(pairing = false, message = "No network. Connect to the computer's Wi-Fi.") }
            return
        }
        startService()
        server?.openPairing(PAIR_MS)
        window?.cancel()
        window = scope.launch {
            delay(PAIR_MS)
            closePairing()
        }
        refresh()
    }

    fun closePairing() {
        window?.cancel()
        server?.closePairing()
        flow.update { it.copy(pairing = false, request = null) }
        if (store.all().isEmpty()) stop()
        refresh()
    }

    /** The user compared the numbers. */
    fun answer(yes: Boolean) {
        val request = flow.value.request ?: return
        server?.answer(yes)
        flow.update { it.copy(request = null, pairing = false, message = if (yes) "Paired with ${request.name}" else null) }
        window?.cancel()
        refresh()
    }

    fun unpair(id: String) {
        store.remove(id)
        app.forget(id)
        if (store.all().isEmpty() && !flow.value.pairing) stop()
        refresh()
    }

    /** "Play on computer": the queue from where it is. The phone pauses once the computer plays. */
    fun playOnComputer(id: String? = null) {
        val to = id ?: flow.value.computers.firstOrNull { it.connected }?.id
        if (to == null || !app.connected(to)) {
            flow.update { it.copy(message = "The computer is not connected.") }
            return
        }
        scope.launch {
            val sent = app.sendToComputer(to)
            flow.update { it.copy(message = if (sent) "Sent to the computer…" else "Nothing is playing.") }
        }
    }

    fun clearMessage() = flow.update { it.copy(message = null) }

    /** Where songs from the computer go; 0 switches it off. The screen asks for the permission to write first. */
    fun setReceiveFolder(folder: Long) {
        store.receiveFolder = folder
        refresh()
    }

    private fun receiveTree(): SafTree? {
        val folder = library.folders.value.firstOrNull { it.id == store.receiveFolder && !it.single } ?: return null
        val tree = Uri.parse(folder.uri)
        val mayWrite = context.contentResolver.persistedUriPermissions.any { it.isWritePermission && it.uri == tree }
        return if (mayWrite) SafTree(context.contentResolver, tree, true) else null
    }

    private fun arrived() {
        val folder = store.receiveFolder
        scope.launch { library.rescanFolder(folder) }
        flow.update { it.copy(message = "New songs came from the computer.") }
    }

    private fun answered(ok: Boolean, message: String) {
        flow.update { it.copy(message = message.ifBlank { if (ok) "Playing on the computer" else "The computer could not play it" }) }
    }

    private fun refresh() {
        flow.update { s ->
            s.copy(
                enabled = store.enabled, receiveFolder = store.receiveFolder,
                computers = store.all().map { PairedComputer(it.first, it.second, app.connected(it.first)) },
            )
        }
    }

    private fun startServer() {
        if (server != null) return
        val address = lanAddress() ?: return
        val s = LinkServer(
            store, app,
            { name, number -> scope.launch { flow.update { it.copy(request = PairRequest(name, number)) } } },
            store.phoneId, "${Build.MANUFACTURER} ${Build.MODEL}",
        )
        try {
            // every interface: the address changes with the network, and only local peers are answered
            val port = s.start(InetAddress.getByName("0.0.0.0"), DISCOVERY_PORT, PORT, PORT + 2, PORT + 3, 0)
            server = s
            flow.update { it.copy(address = "${address.hostAddress}:$port") }
        } catch (e: java.io.IOException) {
            Log.w("Dreepy", "the link cannot listen", e)
            return
        }
        watching = scope.launch {
            while (true) {
                delay(5_000)
                refresh()
                lanAddress()?.let { a -> flow.update { it.copy(address = "${a.hostAddress}:${it.address.substringAfterLast(':')}") } }
            }
        }
    }

    private fun startService() {
        try {
            context.startForegroundService(Intent(context, LinkService::class.java))
        } catch (e: IllegalStateException) {
            // from the background Android does not allow it: the link holds while the app lives, and resumes when opened
            Log.w("Dreepy", "the link has no service for now", e)
        }
    }

    fun stop() {
        watching?.cancel()
        window?.cancel()
        server?.stop()
        server = null
        context.stopService(Intent(context, LinkService::class.java))
        flow.update { it.copy(address = "", pairing = false, request = null) }
    }

    companion object {
        const val PORT = 47820
        const val DISCOVERY_PORT = 47821
        private const val PAIR_MS = 120_000L

        /** The address a computer on the same network would use. */
        fun lanAddress(): InetAddress? = try {
            NetworkInterface.getNetworkInterfaces().asSequence()
                .filter { it.isUp && !it.isLoopback && (it.name.startsWith("wlan") || it.name.startsWith("eth") || it.name.startsWith("ap") || it.name.startsWith("usb") || it.name.startsWith("rndis")) }
                .flatMap { it.inetAddresses.asSequence() }
                .firstOrNull { it is Inet4Address && it.isSiteLocalAddress }
        } catch (_: java.net.SocketException) {
            null
        }
    }
}
