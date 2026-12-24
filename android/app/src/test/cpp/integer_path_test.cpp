// What Dreepy relies on in the copied converter: integer PCM of the DAC's width or narrower arrives bit for bit.
#include "pcm_converter.h"

#include <cassert>

using namespace bitperfect;

static void check(CapturePcmFormat from, uac::PcmFormat to) {
    const size_t in = captureBytesPerSample(from), out = pcmBytesPerSample(to);
    std::vector<uint8_t> src, scratch;
    for (int i = 0; i < 4096; i++) src.push_back(static_cast<uint8_t>(i * 131 + i / 7));
    CaptureBlockStats stats;
    const size_t frames = src.size() / (2 * in);
    assert(convertCapturedPcmBlock(src.data(), frames * 2 * in, from, to, 2, 0, scratch, stats) == frames * 2 * out);
    for (size_t s = 0; s < 2 * frames; s++) {
        // little endian and aligned at the top: the low bytes of a wider sample are zero
        for (size_t b = 0; b < out; b++) assert(scratch[s * out + b] == (b < out - in ? 0 : src[s * in + b - (out - in)]));
    }
}

int main() {
    check(CapturePcmFormat::S16_LE, uac::PcmFormat::S16_LE);
    check(CapturePcmFormat::S16_LE, uac::PcmFormat::S24_3LE);
    check(CapturePcmFormat::S16_LE, uac::PcmFormat::S24_LE_32);
    check(CapturePcmFormat::S16_LE, uac::PcmFormat::S32_LE);
    check(CapturePcmFormat::S24_3LE, uac::PcmFormat::S24_3LE);
    check(CapturePcmFormat::S24_3LE, uac::PcmFormat::S24_LE_32);
    check(CapturePcmFormat::S24_3LE, uac::PcmFormat::S32_LE);
    check(CapturePcmFormat::S32_LE, uac::PcmFormat::S32_LE);
    return 0;
}
