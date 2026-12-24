// The server while the Sync screen is in front (SyncPlugin.java and the state of SyncPage.svelte).
package app.dreepy.player.sync

import java.io.IOException
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update

const val SYNC_PORT = 47800

data class SyncState(
    /** "192.168.1.20", with ":port" when it is not the usual one; empty while the server is off. */
    val address: String = "",
    val code: String = "",
    val writable: Boolean = false,
    val error: String? = null,
    /** Files that arrived since the screen was opened. */
    val received: Int = 0,
    /** What the server is doing for the computer, or empty. */
    val working: String = "",
    val done: Boolean = false,
)

/** The phone's address on Wi-Fi (or its own hotspot): never the mobile network's. */
fun wifiAddress(): InetAddress? {
    try {
        for (n in NetworkInterface.getNetworkInterfaces()?.toList().orEmpty()) {
            val name = n.name
            if (!n.isUp || n.isLoopback || !(name.startsWith("wlan") || name.startsWith("swlan") || name.startsWith("ap") || name.startsWith("eth"))) continue
            for (a in n.inetAddresses) if (a is Inet4Address && (a.isSiteLocalAddress || a.isLinkLocalAddress)) return a
        }
    } catch (ignored: IOException) {
        // no network to list
    }
    return null
}

class SyncSession(private val address: () -> InetAddress? = ::wifiAddress, private val ports: IntArray = intArrayOf(SYNC_PORT, 47801, 47802, 0)) {
    private val flow = MutableStateFlow(SyncState())
    val state: StateFlow<SyncState> = flow
    private var server: SyncServer? = null

    /** Files that arrived since the library was last read: a sync that broke off leaves some. */
    @Volatile var unread = 0
        private set

    /** Starts (again) over `tree`, answering with `app`; a new code each time. */
    @Synchronized
    fun start(tree: SyncServer.Tree, app: SyncServer.App) {
        stop()
        val at = address()
        if (at == null) {
            flow.update { it.copy(error = "This phone is not connected to Wi-Fi.") }
            return
        }
        lateinit var mine: SyncServer
        mine = SyncServer(tree, { name, body -> answer(mine, app, name, body) }, object : SyncServer.Events {
            override fun code(code: String) = flow.update { it.copy(code = code) }
            override fun received(path: String) {
                unread++
                flow.update { it.copy(received = it.received + 1, done = false) }
            }
        })
        server = mine
        try {
            val port = mine.start(at, *ports)
            val shown = if (port == SYNC_PORT) at.hostAddress!! else "${at.hostAddress}:$port"
            flow.update { it.copy(address = shown, writable = tree.writable(), error = null) }
        } catch (e: IOException) {
            stop()
            flow.update { it.copy(error = "Could not start: ${e.message}") }
        }
    }

    @Synchronized
    fun stop() {
        server?.stop()
        server = null
        flow.update { it.copy(address = "", code = "", working = "") }
    }

    private fun answer(from: SyncServer, app: SyncServer.App, name: String, body: ByteArray): ByteArray {
        flow.update { it.copy(working = if (name == "apply") "Updating your library…" else "Comparing…") }
        try {
            val out = app.handle(name, body)
            if (name == "apply") {
                unread = 0
                flow.update { it.copy(done = true) }
            }
            return out
        } finally {
            // a server that was stopped meanwhile has no more say
            synchronized(this) { if (server === from) flow.update { it.copy(working = "") } }
        }
    }
}
