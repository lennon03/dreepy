// From github.com/AnnChongS/BitPerfect-Android-DAC, bitperfect-usb-bridge, commit 8f4eedd (include/pcm_converter.h). MIT, (c) 2026
// BitPerfect Audio Contributors (THIRD_PARTY.md). Only the integer unpack and pack (a shift of a
// negative number fixed): Dreepy sends finished PCM (usb/Pcm.java).
#pragma once

#include "uac_types.h"

#include <cstddef>
#include <cstdint>

namespace bitperfect {

inline size_t pcmBytesPerSample(uac::PcmFormat fmt) {
    switch (fmt) {
        case uac::PcmFormat::S16_LE:     return 2;
        case uac::PcmFormat::S24_3LE:    return 3;
        case uac::PcmFormat::S24_LE_32:  return 4;
        case uac::PcmFormat::S32_LE:     return 4;
        case uac::PcmFormat::Float32_LE: return 4;
        default:                         return 0;
    }
}

inline size_t pcmFrameBytes(uac::PcmFormat fmt, uint8_t channels) {
    return pcmBytesPerSample(fmt) * static_cast<size_t>(channels);
}

/**
 * Unpacks one sample from packed integer PCM into canonical MSB-aligned int32_t.
 */
inline int32_t unpackSample(const uint8_t* src, uac::PcmFormat fmt) {
    switch (fmt) {
        case uac::PcmFormat::S16_LE: {
            uint16_t u = static_cast<uint16_t>(src[0]) |
                         (static_cast<uint16_t>(src[1]) << 8);
            return static_cast<int32_t>(static_cast<uint32_t>(u) << 16);
        }
        case uac::PcmFormat::S24_3LE: {
            // Place 24-bit LE into top 24 bits of signed 32-bit int (MSB-aligned, bit-exact)
            uint32_t u = (static_cast<uint32_t>(src[0]) << 8) |
                         (static_cast<uint32_t>(src[1]) << 16) |
                         (static_cast<uint32_t>(src[2]) << 24);
            return static_cast<int32_t>(u);
        }
        case uac::PcmFormat::S32_LE: {
            uint32_t u = static_cast<uint32_t>(src[0]) |
                         (static_cast<uint32_t>(src[1]) << 8) |
                         (static_cast<uint32_t>(src[2]) << 16) |
                         (static_cast<uint32_t>(src[3]) << 24);
            return static_cast<int32_t>(u);
        }
        default:
            return 0;
    }
}

/**
 * Packs canonical 32-bit signed integer PCM (MSB-aligned) into target DAC wire format
 * with zero bit loss.
 */
inline void packInt32Sample(int32_t s32, uac::PcmFormat fmt, uint8_t* dst) {
    uint32_t u = static_cast<uint32_t>(s32);
    switch (fmt) {
        case uac::PcmFormat::S16_LE: {
            uint16_t s16 = static_cast<uint16_t>(u >> 16);
            dst[0] = static_cast<uint8_t>(s16 & 0xFFu);
            dst[1] = static_cast<uint8_t>((s16 >> 8) & 0xFFu);
            break;
        }
        case uac::PcmFormat::S24_3LE: {
            dst[0] = static_cast<uint8_t>((u >> 8) & 0xFFu);
            dst[1] = static_cast<uint8_t>((u >> 16) & 0xFFu);
            dst[2] = static_cast<uint8_t>((u >> 24) & 0xFFu);
            break;
        }
        case uac::PcmFormat::S24_LE_32: {
            dst[0] = 0x00u;
            dst[1] = static_cast<uint8_t>((u >> 8) & 0xFFu);
            dst[2] = static_cast<uint8_t>((u >> 16) & 0xFFu);
            dst[3] = static_cast<uint8_t>((u >> 24) & 0xFFu);
            break;
        }
        case uac::PcmFormat::S32_LE: {
            dst[0] = static_cast<uint8_t>(u & 0xFFu);
            dst[1] = static_cast<uint8_t>((u >> 8) & 0xFFu);
            dst[2] = static_cast<uint8_t>((u >> 16) & 0xFFu);
            dst[3] = static_cast<uint8_t>((u >> 24) & 0xFFu);
            break;
        }
        default:
            break;
    }
}

/** `frames` stereo frames of packed integer PCM (`bits` 16, 24 or 32) laid into the DAC's format. Returns the bytes written. */
inline size_t repackStereo(const uint8_t* src, size_t frames, int bits, uac::PcmFormat dst, uint8_t* out) {
    const uac::PcmFormat from = bits == 16 ? uac::PcmFormat::S16_LE : bits == 24 ? uac::PcmFormat::S24_3LE : uac::PcmFormat::S32_LE;
    const size_t in = pcmBytesPerSample(from), to = pcmBytesPerSample(dst);
    for (size_t i = 0; i < frames * 2; ++i) packInt32Sample(unpackSample(src + i * in, from), dst, out + i * to);
    return frames * 2 * to;
}

} // namespace bitperfect
