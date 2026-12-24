package app.dreepy.player.sound

import android.content.Context
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.withContext

/** `wav`: the room file (BRIR) as picked; the player gives it to the processor while `enabled`. */
data class Room(val name: String? = null, val enabled: Boolean = false, val wav: ByteArray? = null) {
    val on: Boolean get() = enabled && wav != null
}

/** The convolution's room file and switch, kept in the app's files. */
class RoomStore(context: Context) {
    private val file = File(context.filesDir, "room.wav")
    private val prefs = context.getSharedPreferences("room", Context.MODE_PRIVATE)
    private val flow = MutableStateFlow(Room())
    val room: StateFlow<Room> = flow

    /** Reads the stored file; call once, off the main thread is done inside. */
    suspend fun load() = withContext(Dispatchers.IO) {
        val wav = file.takeIf(File::exists)?.readBytes()
        flow.value = Room(prefs.getString("name", null), prefs.getBoolean("enabled", false), wav)
    }

    /** A picked file; the caller has checked that the processor takes it. */
    suspend fun set(name: String, wav: ByteArray) = withContext(Dispatchers.IO) {
        require(wav.size <= MAX_BYTES) { "The file is larger than 15 MB." }
        file.writeBytes(wav)
        prefs.edit().putString("name", name).putBoolean("enabled", true).apply()
        flow.value = Room(name, true, wav)
    }

    fun setEnabled(on: Boolean) {
        prefs.edit().putBoolean("enabled", on).apply()
        flow.value = flow.value.copy(enabled = on)
    }

    fun remove() {
        file.delete()
        prefs.edit().clear().apply()
        flow.value = Room()
    }

    companion object {
        const val MAX_BYTES = 15 * 1024 * 1024
    }
}
