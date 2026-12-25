package app.dreepy.player.playback

import app.dreepy.player.playback.Pcm.Encoding.F32
import app.dreepy.player.playback.Pcm.Encoding.S16
import app.dreepy.player.playback.Pcm.Encoding.S32
import org.junit.Assert.assertEquals
import org.junit.Test

class DecoderWidthTest {
    @Test
    fun aDecoderThatGives16BitAndSaysOtherwiseIsNotBelieved() {
        // 4096 stereo frames of 16-bit are 16384 bytes
        assertEquals(S16, givenEncoding(F32, 16384, 4096, 2))
        assertEquals(S16, givenEncoding(S32, 16384, 4096, 2))
    }

    @Test
    fun anHonestOneIs() {
        assertEquals(F32, givenEncoding(F32, 32768, 4096, 2))
        assertEquals(S16, givenEncoding(S16, 16384, 4096, 2))
        assertEquals(S32, givenEncoding(S32, 32768, 4096, 2))
        assertEquals("no timestamps, nothing to go by", F32, givenEncoding(F32, 16384, 0, 2))
    }
}
