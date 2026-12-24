package app.dreepy.player.usb

import java.io.File
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertEquals
import org.junit.Assume.assumeTrue
import org.junit.Test

/**
 * The C++ that needs no USB (descriptor parser, repacking, ring, packet pacer), compiled for this machine with
 * AddressSanitizer (app/src/test/cpp). Skipped without g++.
 */
class UsbNativeTest {
    private fun run(vararg command: String): Pair<Int, String> {
        val log = File.createTempFile("usb-native", ".log")
        try {
            val p = ProcessBuilder(*command).redirectErrorStream(true).redirectOutput(log).start()
            check(p.waitFor(4, TimeUnit.MINUTES)) { p.destroyForcibly(); "timed out: ${command.first()}" }
            return p.exitValue() to log.readText()
        } finally {
            log.delete()
        }
    }

    @Test
    fun engineParts() {
        assumeTrue(runCatching { run("g++", "--version").first == 0 }.getOrDefault(false))
        val engine = File("src/main/cpp/engine")
        val binary = File.createTempFile("usb-native", ".bin")
        try {
            val (built, errors) = run(
                "g++", "-std=c++17", "-g", "-fsanitize=address,undefined", "-fno-sanitize-recover", "-DHOST_UNIT_TEST",
                "-I", engine.path, File(engine, "uac_parser.cpp").path, "src/test/cpp/usb_native_test.cpp", "-o", binary.path,
            )
            assertEquals(errors, 0, built)
            val (exit, output) = run(binary.path)
            assertEquals(output, 0, exit)
        } finally {
            binary.delete()
        }
    }
}
