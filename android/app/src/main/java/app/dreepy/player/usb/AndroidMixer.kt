package app.dreepy.player.usb

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioMixerAttributes
import android.media.AudioTrack
import android.os.Build
import android.util.Log
import androidx.annotation.RequiresApi

private val media: AudioAttributes =
    AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build()

fun isUsbOutput(d: AudioDeviceInfo) = d.type == AudioDeviceInfo.TYPE_USB_DEVICE || d.type == AudioDeviceInfo.TYPE_USB_HEADSET

/** [MixerRoute] as Android has it: `AudioMixerAttributes`, USB only, optional for each phone maker. */
class AndroidMixer(context: Context) : MixerRoute {
    private val audio = context.getSystemService(AudioManager::class.java)
    override val sdk = Build.VERSION.SDK_INT

    private fun outputs() = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).filter(::isUsbOutput)

    override fun devices(): List<MixerDevice> = outputs().map {
        MixerDevice(it.id, it.productName.toString(), if (Build.VERSION.SDK_INT >= 34) offered(it).keys.toList() else emptyList())
    }

    /** The DAC's bit-perfect stereo formats with integer samples. */
    @RequiresApi(34)
    private fun offered(device: AudioDeviceInfo): Map<Formats.Format, AudioMixerAttributes> {
        val found = LinkedHashMap<Formats.Format, AudioMixerAttributes>()
        for (a in audio.getSupportedMixerAttributes(device)) {
            if (a.mixerBehavior != AudioMixerAttributes.MIXER_BEHAVIOR_BIT_PERFECT || a.format.channelCount != 2) continue
            val bits = when (a.format.encoding) {
                AudioFormat.ENCODING_PCM_16BIT -> 16
                AudioFormat.ENCODING_PCM_24BIT_PACKED -> 24
                AudioFormat.ENCODING_PCM_32BIT -> 32
                else -> 0
            }
            if (bits > 0) found[Formats.Format(a.format.sampleRate, bits)] = a
        }
        return found
    }

    override fun open(device: MixerDevice, format: Formats.Format): MixerOpen {
        if (Build.VERSION.SDK_INT < 34) return MixerOpen(null, "Android's bit-perfect mixer needs Android 14 or newer")
        return try {
            open34(device, format)
        } catch (e: RuntimeException) { // still worth a try with our driver
            Log.w("Dreepy", "mixer route not opened", e)
            MixerOpen(null, "Android could not open the DAC: ${e.message}")
        }
    }

    @RequiresApi(34)
    private fun open34(device: MixerDevice, format: Formats.Format): MixerOpen {
        val info = outputs().firstOrNull { it.id == device.id } ?: return MixerOpen(null, "${device.name} is not connected")
        val mixer = offered(info).entries.firstOrNull { it.key.rate == format.rate && it.key.bits == format.bits }?.value
            ?: return MixerOpen(null, "${device.name} does not take ${Formats.khz(format.rate)}")
        if (!audio.setPreferredMixerAttributes(media, info, mixer)) {
            return MixerOpen(null, "Android did not accept bit-perfect output for ${device.name}")
        }
        if (mixer != audio.getPreferredMixerAttributes(media, info)) {
            audio.clearPreferredMixerAttributes(media, info)
            return MixerOpen(null, "Android did not confirm bit-perfect output for ${device.name}")
        }
        var track: AudioTrack? = null
        try {
            val frame = 2 * Pcm.bytes(format.bits)
            val least = AudioTrack.getMinBufferSize(format.rate, AudioFormat.CHANNEL_OUT_STEREO, mixer.format.encoding)
            val t = AudioTrack.Builder()
                .setAudioAttributes(media)
                .setAudioFormat(mixer.format)
                .setTransferMode(AudioTrack.MODE_STREAM)
                .setBufferSizeInBytes(maxOf(2 * least, format.rate / 4 * frame))
                .build()
            track = t
            t.setStartThresholdInFrames(1) // also a song shorter than the buffer
            check(t.setPreferredDevice(info)) { "the track cannot be sent to it" }
            return MixerOpen(Open(t, info, mixer), null)
        } catch (e: RuntimeException) {
            track?.release()
            audio.clearPreferredMixerAttributes(media, info)
            throw e
        }
    }

    @RequiresApi(34)
    private inner class Open(val track: AudioTrack, val device: AudioDeviceInfo, val mixer: AudioMixerAttributes) : MixerStream {
        @Volatile private var seen = false
        override val output: Output = MixerOutput(track)

        override fun routed(): Boolean {
            val now = track.routedDevice ?: return true // null until Android has decided
            if (now.id != device.id) return false
            seen = true
            return true
        }

        override fun confirmed() = seen && audio.getPreferredMixerAttributes(media, device) == mixer

        override fun figures(): MixerFigures {
            val now = audio.getPreferredMixerAttributes(media, device)
            val accepted = if (now == null) "nothing" else {
                val behaviour = if (now.mixerBehavior == AudioMixerAttributes.MIXER_BEHAVIOR_BIT_PERFECT) "bit-perfect" else "default mixer"
                "$behaviour, ${now.format.sampleRate} Hz, encoding ${now.format.encoding}"
            }
            return MixerFigures(accepted, track.routedDevice?.productName?.toString().orEmpty(), track.underrunCount, track.sampleRate, track.format.encoding)
        }

        override fun close() {
            audio.clearPreferredMixerAttributes(media, device)
        }
    }
}
