package app.dreepy.player.playback

import android.content.Context
import android.content.Intent
import android.util.Log
import app.dreepy.player.library.Library
import app.dreepy.player.sound.HeadModels
import app.dreepy.player.sound.RoomStore
import app.dreepy.player.sound.SoundStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/** The player of the app: `PlayerCore` with Android's parts, its queue kept in preferences and its foreground service. */
class PlayerImpl private constructor(private val core: PlayerCore) : Player by core {
    companion object {
        operator fun invoke(
            context: Context, scope: CoroutineScope, library: Library, sound: SoundStore, heads: HeadModels, room: RoomStore,
            outputs: OutputProvider, libraryMode: LibraryMode,
        ): PlayerImpl {
            val app = context.applicationContext
            // the player volume starts at full once per launch: loudness is set by the preamp, the gear and the volume cap
            if (sound.settings.value.playerVolumeDb != START_MAX_PLAYER_DB) sound.replace(sound.settings.value.copy(playerVolumeDb = START_MAX_PLAYER_DB))
            lateinit var core: PlayerCore
            val deck = AndroidDeck(app, scope, sound, room, heads, outputs, { token, external -> core.outputIsExternal(token, external) }, libraryMode)
            val focus = SystemFocus(app, { core.focusLost(it) }, { core.focusGained() })
            core = PlayerCore(
                scope, library, StoreSound(sound, room, scope), CoreRules(heads), deck, AndroidAnalysis(app, scope, library, heads), focus,
                privacy = libraryMode.state,
            )
            val prefs = app.getSharedPreferences("playback", Context.MODE_PRIVATE)
            SavedPlayback.decode(prefs.getString("saved", null))?.let(core::restore)
            var last = prefs.getString("saved", null)
            val save = {
                core.snapshot()?.encode()?.takeIf { it != last }?.let {
                    last = it
                    prefs.edit().putString("saved", it).apply()
                }
                Unit
            }
            scope.launch {
                while (isActive) {
                    delay(2000)
                    save()
                }
            }
            // a pause is often the last thing before the app goes
            scope.launch { core.state.map { it.playing }.distinctUntilChanged().collect { if (!it) save() } }
            // the service starts when a song first plays (the app is in front then) and stays until the queue is empty
            scope.launch {
                core.state.map { it.playing }.distinctUntilChanged().collect { playing ->
                    if (!playing) return@collect
                    try {
                        app.startForegroundService(Intent(app, PlaybackService::class.java))
                    } catch (e: IllegalStateException) {
                        Log.w("Dreepy", "playback service not started", e)
                    } catch (e: SecurityException) {
                        Log.w("Dreepy", "playback service not started", e)
                    }
                }
            }
            // "Measure all songs" keeps going in the background (the run is started from the app, so the app is in front)
            scope.launch {
                core.measureStatus.map { it.running }.distinctUntilChanged().collect { running ->
                    if (!running) return@collect
                    try {
                        app.startForegroundService(Intent(app, MeasureService::class.java))
                    } catch (e: IllegalStateException) {
                        Log.w("Dreepy", "measuring service not started", e)
                    } catch (e: SecurityException) {
                        Log.w("Dreepy", "measuring service not started", e)
                    }
                }
            }
            return PlayerImpl(core)
        }

        /** `START_MAX_PLAYER_DB` of shared/defaults.ts. */
        private const val START_MAX_PLAYER_DB = 0.0
    }

    /** True while the song goes to a USB DAC (or another output of the provider). */
    val external get() = core.external
}
