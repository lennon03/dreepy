package app.dreepy.player.usb

import java.io.File
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertEquals
import org.junit.Assume.assumeTrue
import org.junit.Test

/**
 * The C++ that needs no USB, compiled for this machine with AddressSanitizer: upstream's own tests (descriptor parser,
 * repacking, ring, packet pacer) and ours of what we rely on. Skipped without g++.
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

    private fun test(main: String, vararg sources: String) {
        assumeTrue(runCatching { run("g++", "--version").first == 0 }.getOrDefault(false))
        val engine = "src/main/cpp/upstream"
        val binary = File.createTempFile("usb-native", ".bin")
        try {
            val (built, errors) = run(
                "g++", "-std=c++17", "-g", "-fsanitize=address,undefined", "-fno-sanitize-recover", "-DHOST_UNIT_TEST", "-pthread",
                // the copied converter shifts negative integers left, which only C++20 defines; we do not edit it
                "-fno-sanitize=shift-base",
                "-I", "$engine/include", *sources.map { "$engine/src/$it" }.toTypedArray(), "src/test/cpp/$main", "-o", binary.path,
            )
            assertEquals(errors, 0, built)
            val (exit, output) = run(binary.path)
            assertEquals(output, 0, exit)
        } finally {
            binary.delete()
        }
    }

    @Test
    fun parser() = test("upstream/test_uac_parser.cpp", "uac_parser.cpp")

    @Test
    fun ringPacerAndConverter() = test("upstream/test_phase2_dsp.cpp")

    @Test
    fun ourIntegerSamplesPassUntouched() = test("integer_path_test.cpp")
}
