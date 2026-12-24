package app.dreepy.player.playback

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import app.dreepy.core.HeadroomChain
import app.dreepy.core.LabMode
import app.dreepy.core.Settings
import app.dreepy.core.cleanSpatialMode
import app.dreepy.core.headroomPeakDb as coreHeadroomPeakDb
import app.dreepy.core.hrtfAssets
import app.dreepy.core.needsSpatialGain as coreNeedsSpatialGain
import app.dreepy.core.spatialGain as coreSpatialGain
import app.dreepy.core.spatialHrtfId
import app.dreepy.player.sound.HeadModels
import app.dreepy.player.sound.PlayContext
import app.dreepy.player.sound.RoomStore
import app.dreepy.player.sound.SoundStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn

class CoreRules(private val heads: HeadModels) : Rules {
    override fun playRender(mode: String): String {
        val clean = cleanSpatialMode(mode)
        val id = spatialHrtfId(clean) ?: return clean
        // the models with no address come with the app; the others play once they are downloaded
        val ready = id in heads.state.value.ready || hrtfAssets().any { it.id == id && !it.url.startsWith("http") }
        return if (ready) clean else "stereo"
    }

    override fun spatialGain(gainDb: Double?, measuredIn: String?, render: String) = coreSpatialGain(gainDb, measuredIn, render).gainDb
    override fun needsSpatialGain(gainDb: Double?, measuredIn: String?, render: String) = coreNeedsSpatialGain(gainDb, measuredIn, render)
    override fun headroomPeakDb(peakDb: Double?, labGain: Boolean, convolution: Boolean, multichannel: Boolean) =
        coreHeadroomPeakDb(peakDb, HeadroomChain(labGain, convolution, multichannel))
}

/** The lab as it applies now (shared/loudness/config.ts `activeLab`). */
fun activeLab(s: Settings): Lab = when (s.loudnessLab?.mode.takeIf { s.eqEnabled }) {
    null, LabMode.OFF -> Lab.NONE
    LabMode.ISO_STATIC -> Lab.ISO_STATIC
    LabMode.DYNAMIC -> Lab.DYNAMIC
    LabMode.HYBRID -> if (s.volumeEqEnabled) Lab.HYBRID else Lab.DYNAMIC
}

class StoreSound(private val sound: SoundStore, room: RoomStore, scope: CoroutineScope) : SoundPort {
    override val spatialMode: StateFlow<String> =
        sound.settings.map { it.spatialMode }.stateIn(scope, SharingStarted.Eagerly, sound.settings.value.spatialMode)
    override val lab: StateFlow<Lab> = sound.settings.map(::activeLab).stateIn(scope, SharingStarted.Eagerly, activeLab(sound.settings.value))
    override val convolution: StateFlow<Boolean> = room.room.map { it.on }.stateIn(scope, SharingStarted.Eagerly, room.room.value.on)

    override fun setContext(context: PlayContext) {
        // the processor's rate stays until the next song says its own
        sound.context.value = context.copy(sampleRate = sound.context.value.sampleRate)
    }
}

class SystemFocus(context: Context, private val lost: (transient: Boolean) -> Unit, private val gained: () -> Unit) : Focus {
    private val audio = context.applicationContext.getSystemService(AudioManager::class.java)
    private var held = false

    private val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
        .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
        .setOnAudioFocusChangeListener({ change ->
            when (change) {
                AudioManager.AUDIOFOCUS_LOSS -> {
                    held = false
                    lost(false)
                }
                AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> lost(true)
                AudioManager.AUDIOFOCUS_GAIN -> gained()
                // ducking is Android's own for media
            }
        }, Handler(Looper.getMainLooper()))
        .build()

    override fun request(): Boolean {
        if (audio.requestAudioFocus(request) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED) held = true
        return held
    }

    override fun abandon() {
        if (held) audio.abandonAudioFocusRequest(request)
        held = false
    }
}
