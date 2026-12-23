// From github.com/AnnChongS/BitPerfect-Android-DAC, bitperfect-usb-bridge, commit 8f4eedd (src/usb_dac_engine.cpp). MIT, (c) 2026
// BitPerfect Audio Contributors (THIRD_PARTY.md).
// Changed: kept the claiming, clock setup, volume requests and teardown. Removed: capture, sine test, traces to a file, drift
// servo. Added: finished PCM goes in with write(); the volume is read back; close() leaves the volume as it is (theirs set 0 dB).
#include "usb_dac_engine.h"
#include "native_log.h"
#include "pcm_converter.h"
#include "uac_constants.h"
#include "uac_parser.h"

#include <algorithm>
#include <chrono>
#include <cstdlib>
#include <libusb.h>
#include <thread>

namespace bitperfect {

namespace {

inline uint32_t readLe32(const uint8_t* p) {
    return static_cast<uint32_t>(p[0]) | (static_cast<uint32_t>(p[1]) << 8) | (static_cast<uint32_t>(p[2]) << 16) |
           (static_cast<uint32_t>(p[3]) << 24);
}

inline uint32_t readLe24(const uint8_t* p) {
    return static_cast<uint32_t>(p[0]) | (static_cast<uint32_t>(p[1]) << 8) | (static_cast<uint32_t>(p[2]) << 16);
}

// Stereo integer PCM whose endpoint has room for the rate (a smaller one would play slow).
bool plays(const uac::AudioStreamAltSetting& alt, uint32_t rate, int usbSpeed) {
    if (!alt.isPcm || alt.pcmFormat == uac::PcmFormat::Unknown || alt.pcmFormat == uac::PcmFormat::Float32_LE || alt.channels != 2) return false;
    const uint32_t base = usbSpeed >= 3 ? 8000u : 1000u;
    const uint32_t interval = alt.interval >= 1 && alt.interval <= 16 ? alt.interval : 1u;
    const uint32_t perSecond = std::max<uint32_t>(1u, base >> (interval - 1u));
    return ((rate + perSecond - 1) / perSecond) * pcmFrameBytes(alt.pcmFormat, 2) <= alt.maxPacketBytesPerInterval;
}

} // namespace

bool UsbDacEngine::initLibusbContext(std::string& outError) {
#if defined(LIBUSB_API_VERSION) && (LIBUSB_API_VERSION >= 0x0100010A)
    const struct libusb_init_option options[] = {
        { .option = LIBUSB_OPTION_NO_DEVICE_DISCOVERY, .value = { .ival = 0 } }
    };
    int rc = libusb_init_context(&ctx_, options, 1);
    if (rc != LIBUSB_SUCCESS) {
        outError = std::string("libusb_init_context(NO_DEVICE_DISCOVERY) failed: ") +
                   libusb_error_name(rc);
        BP_LOGE("%s", outError.c_str());
        return false;
    }
#else
    int optRc = libusb_set_option(nullptr, LIBUSB_OPTION_NO_DEVICE_DISCOVERY);
    if (optRc != LIBUSB_SUCCESS) {
        BP_LOGW("libusb_set_option(NO_DEVICE_DISCOVERY) returned %s", libusb_error_name(optRc));
    }
    int rc = libusb_init(&ctx_);
    if (rc != LIBUSB_SUCCESS) {
        outError = std::string("libusb_init failed: ") + libusb_error_name(rc);
        BP_LOGE("%s", outError.c_str());
        return false;
    }
#endif
    BP_LOGI("libusb initialized (NO_DEVICE_DISCOVERY enabled, version=%d.%d.%d)",
            libusb_get_version()->major,
            libusb_get_version()->minor,
            libusb_get_version()->micro);
    return true;
}

void UsbDacEngine::claimAudioInterfacesLocked() {
    if (!handle_) return;
    libusb_device* dev = libusb_get_device(handle_);
    if (!dev) return;

    libusb_config_descriptor* config = nullptr;
    int rc = libusb_get_active_config_descriptor(dev, &config);
    if (rc != LIBUSB_SUCCESS || !config) {
        rc = libusb_get_config_descriptor(dev, 0, &config);
    }
    if (rc != LIBUSB_SUCCESS || !config) {
        BP_LOGW("Could not enumerate interfaces for libusb_claim_interface: %s",
                libusb_error_name(rc));
        return;
    }

    std::set<int> controlIfaces;
    std::set<int> playbackStreamIfaces;
    std::set<int> captureStreamIfaces;

    int warmupIfNum = -1;
    int warmupAltNum = -1;
    uint8_t warmupEpAddr = 0;
    uint16_t warmupMaxPkt = 0;

    for (int i = 0; i < config->bNumInterfaces; ++i) {
        const libusb_interface& iface = config->interface[i];
        bool isControl = false;
        bool isPlaybackStream = false;
        bool isCaptureStream = false;
        int ifNum = -1;

        for (int a = 0; a < iface.num_altsetting; ++a) {
            const libusb_interface_descriptor& alt = iface.altsetting[a];
            if (alt.bInterfaceClass != uac::USB_CLASS_AUDIO) continue;
            ifNum = alt.bInterfaceNumber;

            if (alt.bInterfaceSubClass == uac::SUBCLASS_AUDIOCONTROL) {
                isControl = true;
            } else if (alt.bInterfaceSubClass == uac::SUBCLASS_AUDIOSTREAMING) {
                for (int e = 0; e < alt.bNumEndpoints; ++e) {
                    const libusb_endpoint_descriptor& ep = alt.endpoint[e];
                    const bool isIso = (ep.bmAttributes & 0x03u) == LIBUSB_ENDPOINT_TRANSFER_TYPE_ISOCHRONOUS;
                    if (!isIso) continue;
                    const bool isOut = (ep.bEndpointAddress & 0x80u) == 0u;
                    if (isOut) {
                        isPlaybackStream = true;
                        if (warmupIfNum < 0 && alt.bAlternateSetting > 0 && ep.wMaxPacketSize > 0) {
                            warmupIfNum = alt.bInterfaceNumber;
                            warmupAltNum = alt.bAlternateSetting;
                            warmupEpAddr = ep.bEndpointAddress;
                            warmupMaxPkt = static_cast<uint16_t>(ep.wMaxPacketSize & 0x07FFu);
                        }
                    } else {
                        isCaptureStream = true;
                    }
                }
            }
        }

        if (ifNum >= 0) {
            if (isControl) controlIfaces.insert(ifNum);
            else if (isPlaybackStream) playbackStreamIfaces.insert(ifNum);
            else if (isCaptureStream) captureStreamIfaces.insert(ifNum);
        }
    }
    libusb_free_config_descriptor(config);

    if (!isQualcommPlatform_) {
        // Universal Offload-Safe Detach Sequence (Xiaomi XRING O1 / Exynos / MediaTek / Tensor / Generic ARM):
        //  1. Detach primary AudioControl IF#0 FIRST so snd-usb-audio / xring_usb_adsp_v1 / mtk-usb-offload
        //     cleanly executes usb_audio_disconnect() and exits ADSP offload mode atomically.
        //  2. Wait 50ms for kernel offload teardown to settle.
        //  3. Detach any still-attached sibling Capture/Playback interfaces (never leaving offload half-bound).
        //  4. Claim IF#0 & Playback IF#2 cleanly with ZERO Stage-1 ISO warmup and ZERO illegal clear_halt!
        for (int acIf : controlIfaces) {
            int active = libusb_kernel_driver_active(handle_, acIf);
            if (active == 1) {
                int detachRc = libusb_detach_kernel_driver(handle_, acIf);
                BP_LOGI("[Universal-1] libusb_detach_kernel_driver(AudioControl IF#%d) -> %s",
                        acIf, libusb_error_name(detachRc));
            }
        }

        std::this_thread::sleep_for(std::chrono::milliseconds(50));

        // Verify sibling Capture/Mic interfaces were released by usb_audio_disconnect(); detach if still active
        for (int micIf : captureStreamIfaces) {
            int active = libusb_kernel_driver_active(handle_, micIf);
            BP_LOGI("[Universal-2] Capture IF#%d kernel_driver_active=%d (after IF#0 detach)", micIf, active);
            if (active == 1) {
                int detachRc = libusb_detach_kernel_driver(handle_, micIf);
                BP_LOGI("[Universal-2] libusb_detach_kernel_driver(Mic IF#%d) -> %s",
                        micIf, libusb_error_name(detachRc));
                std::this_thread::sleep_for(std::chrono::milliseconds(15));
            }
        }

        // Verify & detach Playback interfaces if still kernel-bound
        for (int ifNum : playbackStreamIfaces) {
            int active = libusb_kernel_driver_active(handle_, ifNum);
            BP_LOGI("[Universal-2] Playback IF#%d kernel_driver_active=%d (after IF#0 detach)", ifNum, active);
            if (active == 1) {
                int detachRc = libusb_detach_kernel_driver(handle_, ifNum);
                BP_LOGI("[Universal-2] libusb_detach_kernel_driver(Playback IF#%d) -> %s",
                        ifNum, libusb_error_name(detachRc));
                std::this_thread::sleep_for(std::chrono::milliseconds(15));
            }
        }

        // Claim AudioControl IF#0 then Playback IF#2 (pure interface claim — ZERO ISO traffic during inspect!)
        for (int acIf : controlIfaces) {
            int claimRc = libusb_claim_interface(handle_, acIf);
            if (claimRc == LIBUSB_SUCCESS) {
                claimedInterfaces_.push_back(acIf);
                BP_LOGI("[Universal-3] libusb claimed AudioControl IF#%d successfully", acIf);
            } else {
                BP_LOGW("[Universal-3] libusb_claim_interface(AudioControl IF#%d) returned %s",
                        acIf, libusb_error_name(claimRc));
            }
        }

        if (!controlIfaces.empty() && !playbackStreamIfaces.empty()) {
            std::this_thread::sleep_for(std::chrono::milliseconds(15));
        }

        for (int ifNum : playbackStreamIfaces) {
            int claimRc = libusb_claim_interface(handle_, ifNum);
            if (claimRc == LIBUSB_SUCCESS) {
                claimedInterfaces_.push_back(ifNum);
                BP_LOGI("[Universal-3] libusb claimed Playback IF#%d successfully ", ifNum);
            } else {
                BP_LOGW("[Universal-3] libusb_claim_interface(Playback IF#%d) returned %s",
                        ifNum, libusb_error_name(claimRc));
            }
        }
        return;
    }

    // Qualcomm Snapdragon Stage 1: Detach & claim ONLY Playback AudioStreaming interface(s) (e.g. IF#2) FIRST!
    for (int ifNum : playbackStreamIfaces) {
        int active = libusb_kernel_driver_active(handle_, ifNum);
        if (active == 1) {
            int detachRc = libusb_detach_kernel_driver(handle_, ifNum);
            BP_LOGI("[Stage-1] libusb_detach_kernel_driver(Playback IF#%d) -> %s",
                    ifNum, libusb_error_name(detachRc));
        }
        int claimRc = libusb_claim_interface(handle_, ifNum);
        if (claimRc == LIBUSB_SUCCESS) {
            claimedInterfaces_.push_back(ifNum);
            BP_LOGI("[Stage-1] libusb claimed Playback IF#%d successfully", ifNum);
        } else {
            BP_LOGW("[Stage-1] libusb_claim_interface(Playback IF#%d) returned %s",
                    ifNum, libusb_error_name(claimRc));
        }
    }

    // Qualcomm-only Stage-1 silent ISO warm-up (WITHOUT illegal libusb_clear_halt on ISO endpoint!)
    if (ctx_ && warmupIfNum >= 0 && warmupAltNum > 0 && warmupEpAddr != 0 && warmupMaxPkt > 0) {
        int rcAlt = libusb_set_interface_alt_setting(handle_, warmupIfNum, warmupAltNum);
        if (rcAlt == LIBUSB_SUCCESS) {
            constexpr int kWarmupPkts = 32; // 4ms at High-Speed bInterval=1
            const int pktBytes = std::min<int>(static_cast<int>(warmupMaxPkt), 192);
            std::vector<uint8_t> zeroBuf(static_cast<size_t>(kWarmupPkts * pktBytes), 0u);
            libusb_transfer* xfer = libusb_alloc_transfer(kWarmupPkts);
            if (xfer) {
                int completed = 0;
                auto warmCb = [](libusb_transfer* t) {
                    if (t && t->user_data) {
                        *static_cast<int*>(t->user_data) = 1;
                    }
                };
                libusb_fill_iso_transfer(
                    xfer, handle_, warmupEpAddr,
                    zeroBuf.data(), static_cast<int>(zeroBuf.size()),
                    kWarmupPkts, warmCb, &completed, 100
                );
                libusb_set_iso_packet_lengths(xfer, static_cast<unsigned int>(pktBytes));
                if (libusb_submit_transfer(xfer) == LIBUSB_SUCCESS) {
                    struct timeval tv{0, 40000}; // 40ms max wait
                    for (int spin = 0; spin < 4 && !completed; ++spin) {
                        libusb_handle_events_timeout_completed(ctx_, &tv, &completed);
                    }
                    if (!completed) {
                        libusb_cancel_transfer(xfer);
                        struct timeval tvCancel{0, 15000};
                        libusb_handle_events_timeout_completed(ctx_, &tvCancel, &completed);
                    }
                }
                libusb_free_transfer(xfer);
            }
            libusb_set_interface_alt_setting(handle_, warmupIfNum, 0);
            BP_LOGI("[Stage-1] IF#%d Alt#%d silent warm-up done, back to Alt#0",
                    warmupIfNum, warmupAltNum);
        }
    }

    if (!playbackStreamIfaces.empty() && !controlIfaces.empty()) {
        std::this_thread::sleep_for(std::chrono::milliseconds(15));
    }

    // Qualcomm Stage 2: Detach & claim AudioControl IF#0 ONLY
    for (int acIf : controlIfaces) {
        int active = libusb_kernel_driver_active(handle_, acIf);
        if (active == 1) {
            int detachRc = libusb_detach_kernel_driver(handle_, acIf);
            BP_LOGI("[Stage-2] libusb_detach_kernel_driver(AudioControl IF#%d) -> %s",
                    acIf, libusb_error_name(detachRc));
        }
        int claimRc = libusb_claim_interface(handle_, acIf);
        if (claimRc == LIBUSB_SUCCESS) {
            claimedInterfaces_.push_back(acIf);
            BP_LOGI("[Stage-2] libusb claimed AudioControl IF#%d successfully", acIf);
        } else {
            BP_LOGW("[Stage-2] libusb_claim_interface(AudioControl IF#%d) returned %s",
                    acIf, libusb_error_name(claimRc));
        }
    }

    for (int micIf : captureStreamIfaces) {
        BP_LOGI("[Stage-2] leaving capture IF#%d to the kernel", micIf);
    }
}

int UsbDacEngine::controlTransferAcLocked(
    uint8_t bmRequestType,
    uint8_t bRequest,
    uint16_t wValue,
    uint16_t wIndex,
    uint8_t* data,
    uint16_t wLength,
    unsigned int timeoutMs
) {
    if (!handle_) return LIBUSB_ERROR_NO_DEVICE;
    return libusb_control_transfer(handle_, bmRequestType, bRequest, wValue, wIndex, data, wLength, timeoutMs);
}

void UsbDacEngine::resetAllStreamingInterfacesToAlt0Locked() {
    if (!handle_) return;
    std::set<int> streamingIfs;
    // Strictly reset ONLY AudioStreaming interfaces actually claimed by libusb (e.g. IF#2),
    // never touching unclaimed Capture/Mic IF#1!
    for (int ifNum : claimedInterfaces_) {
        if (ifNum >= 0 && ifNum != profile_.topology.controlInterfaceNumber) {
            streamingIfs.insert(ifNum);
        }
    }
    for (int ifNum : streamingIfs) {
        int rc = libusb_set_interface_alt_setting(handle_, ifNum, 0);
        if (rc == LIBUSB_SUCCESS) {
            BP_LOGI("Set AudioStreaming IF#%d -> Alt#0 (zero-bandwidth idle)", ifNum);
        } else {
            BP_LOGW("set_interface_alt_setting(IF#%d, Alt#0) -> %s", ifNum, libusb_error_name(rc));
        }
    }
}

void UsbDacEngine::unmuteFeatureUnitLocked() {
    if (!handle_ || !profile_.hasPlaybackFeatureUnit) return;
    const auto& fu = profile_.playbackFeatureUnit;
    const int acIf = profile_.topology.controlInterfaceNumber;
    if (acIf < 0) return;

    const uint8_t reqCode = (profile_.uacVersion == uac::UacVersion::Uac2)
                            ? uac::UAC2_REQ_CUR : uac::UAC1_SET_CUR;
    uint8_t unmuteVal = 0;

    if (fu.masterMute) {
        uint16_t wValue = static_cast<uint16_t>((uac::FU_MUTE_CONTROL << 8) | 0u);
        uint16_t wIndex = static_cast<uint16_t>((static_cast<uint16_t>(fu.id) << 8) | (acIf & 0xFF));
        int rc = controlTransferAcLocked(
            uac::REQ_TYPE_CLASS_IF_OUT, reqCode, wValue, wIndex, &unmuteVal, 1, 500
        );
        BP_LOGI("Unmute FU#%u Master(ch=0) -> %s", fu.id, rc == 1 ? "OK" : libusb_error_name(rc));
    } else if (fu.channelMute) {
        uint8_t chCount = std::max<uint8_t>(2u, fu.numLogicalChannels);
        for (uint8_t ch = 1; ch <= chCount; ++ch) {
            uint16_t wValue = static_cast<uint16_t>((uac::FU_MUTE_CONTROL << 8) | ch);
            uint16_t wIndex = static_cast<uint16_t>((static_cast<uint16_t>(fu.id) << 8) | (acIf & 0xFF));
            int rc = controlTransferAcLocked(
                uac::REQ_TYPE_CLASS_IF_OUT, reqCode, wValue, wIndex, &unmuteVal, 1, 500
            );
            BP_LOGI("Unmute FU#%u ch=%u -> %s", fu.id, ch, rc == 1 ? "OK" : libusb_error_name(rc));
        }
    }
}

bool UsbDacEngine::setUac2ClockRateLocked(
    const uac::AudioStreamAltSetting& alt,
    uint32_t sampleRate,
    uint32_t& outVerifiedRate,
    std::string& outError
) {
    const int acIf = profile_.topology.controlInterfaceNumber;
    if (acIf < 0) {
        outError = "Missing AudioControl interface for UAC2 clock switch";
        return false;
    }

    uint8_t clockId = alt.primaryClockSourceId;
    uint8_t routeSelectorId = 0;
    uint8_t routeSelectorPin = 0;

    for (const auto& route : alt.rateClockRoutes) {
        if (route.sampleRate == sampleRate) {
            clockId = route.clockSourceId;
            routeSelectorId = route.clockSelectorId;
            routeSelectorPin = route.clockSelectorPin;
            break;
        }
    }
    if (clockId == 0) {
        outError = "No UAC2 ClockSource Entity ID resolved for playback stream";
        return false;
    }

    // Step 1: Route ALL Clock Selector Units (0x0B) whose input pins contain PrimaryCS (e.g. ID=30)
    // and verify each via GET_CUR readback.
    std::set<uint8_t> configuredSelectors;
    auto selectClockPin = [&](uint8_t selId, uint8_t pin1Based) {
        if (selId == 0 || pin1Based == 0 || !configuredSelectors.insert(selId).second) return;
        uint8_t pinByte = pin1Based;
        const uint16_t wVal = static_cast<uint16_t>((uac::UAC2_CX_CLOCK_SELECTOR_CTRL << 8) | 0u);
        const uint16_t wIdx = static_cast<uint16_t>((static_cast<uint16_t>(selId) << 8) | (acIf & 0xFF));
        int rcSet = controlTransferAcLocked(
            uac::REQ_TYPE_CLASS_IF_OUT, uac::UAC2_REQ_CUR, wVal, wIdx, &pinByte, 1, 1000
        );
        uint8_t readPin = 0;
        int rcGet = controlTransferAcLocked(
            uac::REQ_TYPE_CLASS_IF_IN, uac::UAC2_REQ_CUR, wVal, wIdx, &readPin, 1, 500
        );
        BP_LOGI("UAC2 ClockSelector #%u -> pin=%u (target CS#%u) | SET_CUR=%s, GET_CUR=%s (readbackPin=%u)",
                selId, pin1Based, clockId,
                rcSet == 1 ? "OK" : libusb_error_name(rcSet),
                rcGet == 1 ? "OK" : libusb_error_name(rcGet),
                readPin);
    };

    if (routeSelectorId != 0 && routeSelectorPin != 0) {
        selectClockPin(routeSelectorId, routeSelectorPin);
    }
    for (const auto& sel : profile_.topology.clockSelectors) {
        for (size_t idx = 0; idx < sel.sourceIds.size(); ++idx) {
            if (sel.sourceIds[idx] == clockId) {
                selectClockPin(sel.id, static_cast<uint8_t>(idx + 1));
                break;
            }
        }
    }

    // Step 2: Program Primary ClockSource (e.g. CS#30) to target sample rate + verify GET_CUR & CLOCK_VALID == 1
    uint8_t ratePayload[4] = {
        static_cast<uint8_t>(sampleRate & 0xFFu),
        static_cast<uint8_t>((sampleRate >> 8) & 0xFFu),
        static_cast<uint8_t>((sampleRate >> 16) & 0xFFu),
        static_cast<uint8_t>((sampleRate >> 24) & 0xFFu)
    };
    const uint16_t wValue = static_cast<uint16_t>(uac::UAC2_CS_SAM_FREQ_CONTROL << 8);
    const uint16_t wIndex = static_cast<uint16_t>((static_cast<uint16_t>(clockId) << 8) | (acIf & 0xFF));

    int rc = controlTransferAcLocked(
        uac::REQ_TYPE_CLASS_IF_OUT, uac::UAC2_REQ_CUR, wValue, wIndex, ratePayload, 4, 1000
    );
    if (rc != 4) {
        outError = std::string("UAC2 ClockSource #") + std::to_string(clockId) +
                   " SET_CUR(" + std::to_string(sampleRate) + "Hz) failed: " + libusb_error_name(rc);
        return false;
    }

    std::this_thread::sleep_for(std::chrono::milliseconds(5));

    uint8_t verifyBuf[4] = {0, 0, 0, 0};
    int rcGet = controlTransferAcLocked(
        uac::REQ_TYPE_CLASS_IF_IN, uac::UAC2_REQ_CUR, wValue, wIndex, verifyBuf, 4, 1000
    );
    if (rcGet == 4) {
        outVerifiedRate = readLe32(verifyBuf);
        BP_LOGI("UAC2 ClockSource #%u locked: requested=%u Hz, readback=%u Hz",
                clockId, sampleRate, outVerifiedRate);
    } else {
        outVerifiedRate = 0;
        BP_LOGW("UAC2 ClockSource #%u GET_CUR verify returned %s (rate not confirmed)",
                clockId, libusb_error_name(rcGet));
    }

    uint8_t validByte = 0;
    const uint16_t wValidVal = static_cast<uint16_t>(uac::UAC2_CS_CLOCK_VALID_CONTROL << 8);
    for (int attempt = 0; attempt < 5; ++attempt) {
        int rcValid = controlTransferAcLocked(
            uac::REQ_TYPE_CLASS_IF_IN, uac::UAC2_REQ_CUR, wValidVal, wIndex, &validByte, 1, 300
        );
        if (rcValid == 1) {
            if (validByte == 1) {
                BP_LOGI("UAC2 ClockSource #%u CLOCK_VALID=1 (PLL locked, attempt=%d)",
                        clockId, attempt + 1);
                break;
            }
            if (attempt < 4) {
                std::this_thread::sleep_for(std::chrono::milliseconds(5));
            } else {
                BP_LOGW("UAC2 ClockSource #%u CLOCK_VALID=%u after retries", clockId, validByte);
            }
        } else {
            break;
        }
    }

    // Note: Do NOT touch secondary ADC/Mic ClockSources (e.g. CS#27 for IF#1 Mic on Quark 2),
    // as IF#1 is intentionally left untouched on the kernel driver.
    return true;
}

bool UsbDacEngine::setUac1ClockRateLocked(
    const uac::AudioStreamAltSetting& alt,
    uint32_t sampleRate,
    uint32_t& outVerifiedRate,
    std::string& outError
) {
    if (!alt.uac1SamplingFreqControl) {
        BP_LOGI("UAC1 EP 0x%02X has fixed sample rate, skipping SET_CUR", alt.dataEndpointAddr);
        outVerifiedRate = 0; // a fixed-rate endpoint: nothing to read back
        return true;
    }

    uint8_t rate3[3] = {
        static_cast<uint8_t>(sampleRate & 0xFFu),
        static_cast<uint8_t>((sampleRate >> 8) & 0xFFu),
        static_cast<uint8_t>((sampleRate >> 16) & 0xFFu)
    };
    const uint16_t wValue = static_cast<uint16_t>(uac::UAC1_EP_CS_SAMPLING_FREQ << 8);
    const uint16_t wIndex = alt.dataEndpointAddr;

    int rc = libusb_control_transfer(
        handle_, uac::REQ_TYPE_CLASS_EP_OUT, uac::UAC1_SET_CUR, wValue, wIndex, rate3, 3, 1000
    );
    if (rc != 3) {
        outError = std::string("UAC1 EP SET_CUR(") + std::to_string(sampleRate) +
                   "Hz) failed: " + libusb_error_name(rc);
        return false;
    }

    uint8_t verify3[3] = {0, 0, 0};
    int rcGet = libusb_control_transfer(
        handle_, uac::REQ_TYPE_CLASS_EP_IN, uac::UAC1_GET_CUR, wValue, wIndex, verify3, 3, 500
    );
    outVerifiedRate = (rcGet == 3) ? readLe24(verify3) : 0;
    BP_LOGI("UAC1 EP 0x%02X locked: requested=%u Hz, readback=%u Hz",
            alt.dataEndpointAddr, sampleRate, outVerifiedRate);
    return true;
}

bool UsbDacEngine::configureHardwareLocked(
    const uac::AudioStreamAltSetting& alt,
    uint32_t sampleRate,
    std::string& outError
) {
    BP_LOGI("Configuring DAC hardware: IF#%d Alt#%d (%s, %uch) @ %u Hz "
            "(USB 2.0 spec-strict UAC2 sequence: AS Alt#0 -> ClockSelector/ClockSource -> Alt#%d, zero clear_halt)",
            alt.interfaceNumber, alt.altSetting,
            uac::pcmFormatToString(alt.pcmFormat), alt.channels, sampleRate, alt.altSetting);


    // Step 1: Ensure AudioStreaming interface is in Alt#0 (zero-bandwidth idle) before programming UAC2 clock
    resetAllStreamingInterfacesToAlt0Locked();
    std::this_thread::sleep_for(std::chrono::milliseconds(5));

    uint32_t verifiedRate = 0;
    if (alt.version == uac::UacVersion::Uac2) {
        // Step 2 (strictly while in Alt#0!): Lock Clock Selector(s) + ClockSource
        if (!setUac2ClockRateLocked(alt, sampleRate, verifiedRate, outError)) {
            return false;
        }

        // Note: NEVER call libusb_clear_halt() on Isochronous endpoints (USB 2.0 §5.6.4 forbids
        // HALT on ISO endpoints; calling xhci_endpoint_reset while in Alt#0 deadlocks custom xHCI drivers!).

        // Step 3: Activate Playback AltSetting AFTER clocks are locked so DAC latches
        // its internal digital oversampling filter & MCLK/BCLK/LRCK dividers at the exact target rate!
        int rcAlt = libusb_set_interface_alt_setting(handle_, alt.interfaceNumber, alt.altSetting);
        if (rcAlt != LIBUSB_SUCCESS) {
            outError = std::string("libusb_set_interface_alt_setting(IF#") +
                       std::to_string(alt.interfaceNumber) + ", Alt#" +
                       std::to_string(alt.altSetting) + ") failed: " + libusb_error_name(rcAlt);
            BP_LOGE("%s", outError.c_str());
            return false;
        }
        BP_LOGI("Activated AudioStreaming IF#%d Alt#%d (%s) AFTER clock lock @ %u Hz",
                alt.interfaceNumber, alt.altSetting, uac::pcmFormatToString(alt.pcmFormat), verifiedRate);
    } else {
        // UAC 1.0 sets sampling frequency on the active streaming endpoint
        int rcAlt = libusb_set_interface_alt_setting(handle_, alt.interfaceNumber, alt.altSetting);
        if (rcAlt != LIBUSB_SUCCESS) {
            outError = std::string("libusb_set_interface_alt_setting(IF#") +
                       std::to_string(alt.interfaceNumber) + ", Alt#" +
                       std::to_string(alt.altSetting) + ") failed: " + libusb_error_name(rcAlt);
            BP_LOGE("%s", outError.c_str());
            return false;
        }
        BP_LOGI("Activated AudioStreaming IF#%d Alt#%d (%s)",
                alt.interfaceNumber, alt.altSetting, uac::pcmFormatToString(alt.pcmFormat));
        if (!setUac1ClockRateLocked(alt, sampleRate, verifiedRate, outError)) {
            return false;
        }
    }

    // Step 4: Allow DAC PLL, digital filter & unmute relay to settle cleanly before submitting ISO URBs
    std::this_thread::sleep_for(std::chrono::milliseconds(15));

    // a rate the DAC reports but is not the song's would play at the wrong speed
    if (verifiedRate != 0 && verifiedRate != sampleRate) {
        outError = "The DAC stayed at " + std::to_string(verifiedRate) + " Hz";
        return false;
    }
    // again after SET_INTERFACE: chips that reset their gain to 0 dB there would be at full level
    if (hasVolume() && !setVolumeLocked(volumeQ88_, outError)) return false;

    activeAlt_ = alt;
    activeSampleRate_ = sampleRate;
    hardwareConfigured_ = true;
    rateConfirmed_ = verifiedRate == sampleRate;
    return true;
}

bool UsbDacEngine::open(int fd, uint16_t vid, uint16_t pid, const std::string& name, bool qualcomm, std::string& error) {
    std::lock_guard<std::mutex> lock(mutex_);
    closeLocked();
    isQualcommPlatform_ = qualcomm;
    gone_ = false;
    volumeQ88_ = -20 * 256;
    if (fd < 0 || !initLibusbContext(error)) {
        if (error.empty()) error = "No USB connection";
        return false;
    }
    int rc = libusb_wrap_sys_device(ctx_, static_cast<intptr_t>(fd), &handle_);
    if (rc != LIBUSB_SUCCESS || !handle_) {
        error = std::string("The DAC could not be opened: ") + libusb_error_name(rc);
        handle_ = nullptr;
        closeLocked();
        return false;
    }
    claimAudioInterfacesLocked();
    if (claimedInterfaces_.size() < 2) { // control and streaming
        error = "The phone did not let go of the DAC";
        closeLocked();
        return false;
    }
    if (!uac::UacParser::parseFromLibusbDevice(handle_, vid, pid, name, profile_, error)) {
        closeLocked();
        return false;
    }
    if (isQualcommPlatform_) resetAllStreamingInterfacesToAlt0Locked();
    unmuteFeatureUnitLocked();
    return true;
}

void UsbDacEngine::close() {
    std::lock_guard<std::mutex> lock(mutex_);
    closeLocked();
}

void UsbDacEngine::closeLocked() {
    const bool wasActive = isoStreamer_.isRunning() || hardwareConfigured_;
    isoStreamer_.stop();
    ringBuffer_.reset();
    if (handle_) {
        // the controller settles after the last transfers before the interfaces change
        if (wasActive) std::this_thread::sleep_for(std::chrono::milliseconds(30));
        resetAllStreamingInterfacesToAlt0Locked();
        std::set<int> released(claimedInterfaces_.begin(), claimedInterfaces_.end());
        for (int ifNum : claimedInterfaces_) {
            libusb_release_interface(handle_, ifNum);
            std::this_thread::sleep_for(std::chrono::milliseconds(15));
        }
        claimedInterfaces_.clear();
        // Android's driver gets the DAC back; never libusb_reset_device(), which hangs ports on some phones
        for (int ifNum : released) {
            if (libusb_kernel_driver_active(handle_, ifNum) == 0) libusb_attach_kernel_driver(handle_, ifNum);
        }
        libusb_close(handle_);
        handle_ = nullptr;
    }
    if (ctx_) {
        libusb_exit(ctx_);
        ctx_ = nullptr;
    }
    profile_ = {};
    hardwareConfigured_ = false;
    rateConfirmed_ = false;
    activeSampleRate_ = 0;
}

std::set<std::pair<uint32_t, int>> UsbDacEngine::formats() const {
    std::lock_guard<std::mutex> lock(mutex_);
    std::set<std::pair<uint32_t, int>> found;
    for (const auto& alt : profile_.playbackAltSettings) {
        for (uint32_t rate : alt.sampleRates) {
            if (plays(alt, rate, profile_.usbSpeed)) found.insert({rate, alt.bitResolution});
        }
    }
    return found;
}

std::string UsbDacEngine::report() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return handle_ ? uac::UacParser::formatDiagnosticReport(profile_) : std::string();
}

bool UsbDacEngine::hasVolume() const {
    const auto& fu = profile_.playbackFeatureUnit;
    return profile_.hasPlaybackFeatureUnit && (fu.masterVolume || fu.channelVolume) && profile_.topology.controlInterfaceNumber >= 0;
}

bool UsbDacEngine::volumeRange(int& min, int& max, int& res) const {
    std::lock_guard<std::mutex> lock(mutex_);
    if (!hasVolume()) return false;
    const auto& fu = profile_.playbackFeatureUnit;
    min = fu.volumeRangeQueried ? fu.volumeMinQ88 : -127 * 256;
    max = fu.volumeRangeQueried ? fu.volumeMaxQ88 : 0;
    res = fu.volumeRangeQueried && fu.volumeResQ88 > 0 ? fu.volumeResQ88 : 1;
    return true;
}

bool UsbDacEngine::setVolume(int q88, std::string& error) {
    std::lock_guard<std::mutex> lock(mutex_);
    return setVolumeLocked(q88, error);
}

// The master control where there is one, else both channels; each is read back.
bool UsbDacEngine::setVolumeLocked(int q88, std::string& error) {
    volumeQ88_ = q88;
    if (!handle_ || !hasVolume()) {
        error = "The DAC has no volume control";
        return false;
    }
    const auto& fu = profile_.playbackFeatureUnit;
    const bool uac2 = profile_.uacVersion == uac::UacVersion::Uac2;
    const uint16_t wIndex = static_cast<uint16_t>((static_cast<uint16_t>(fu.id) << 8) | (profile_.topology.controlInterfaceNumber & 0xFF));
    const int first = fu.masterVolume ? 0 : 1;
    const int last = fu.masterVolume ? 0 : std::max<int>(2, fu.numLogicalChannels);
    const int slack = fu.volumeRangeQueried ? std::max<int>(0, fu.volumeResQ88) : 0;
    for (int ch = first; ch <= last; ++ch) {
        const uint16_t wValue = static_cast<uint16_t>((uac::FU_VOLUME_CONTROL << 8) | ch);
        bool said = false;
        for (int attempt = 0; attempt < 3 && !said; ++attempt) {
            uint8_t set[2] = {static_cast<uint8_t>(q88 & 0xFF), static_cast<uint8_t>((q88 >> 8) & 0xFF)};
            uint8_t got[2] = {0, 0};
            if (controlTransferAcLocked(uac::REQ_TYPE_CLASS_IF_OUT, uac2 ? uac::UAC2_REQ_CUR : uac::UAC1_SET_CUR, wValue, wIndex, set, 2, 500) == 2 &&
                controlTransferAcLocked(uac::REQ_TYPE_CLASS_IF_IN, uac2 ? uac::UAC2_REQ_CUR : uac::UAC1_GET_CUR, wValue, wIndex, got, 2, 500) == 2) {
                const int back = static_cast<int16_t>(got[0] | (got[1] << 8));
                said = std::abs(back - q88) <= slack;
            }
            if (!said) std::this_thread::sleep_for(std::chrono::milliseconds(15));
        }
        if (!said) {
            error = "The DAC did not take the volume";
            return false;
        }
    }
    return true;
}

bool UsbDacEngine::configure(uint32_t rate, int bits, std::string& error) {
    std::lock_guard<std::mutex> lock(mutex_);
    if (!handle_) {
        error = "The DAC is not open";
        return false;
    }
    const uac::AudioStreamAltSetting* chosen = nullptr;
    for (const auto& alt : profile_.playbackAltSettings) {
        if (alt.bitResolution != bits || !plays(alt, rate, profile_.usbSpeed)) continue;
        if (std::find(alt.sampleRates.begin(), alt.sampleRates.end(), rate) == alt.sampleRates.end()) continue;
        if (!chosen || alt.pcmFormat == uac::PcmFormat::S24_3LE) chosen = &alt;
    }
    if (!chosen) {
        error = "The DAC does not take this format";
        return false;
    }
    const uac::AudioStreamAltSetting alt = *chosen;
    isoStreamer_.stop();
    ringBuffer_.reset();
    if (!configureHardwareLocked(alt, rate, error)) return false;
    inputBits_ = bits;
    started_ = false;
    const size_t frame = pcmFrameBytes(alt.pcmFormat, 2);
    targetBytes_ = static_cast<size_t>(rate / 5) * frame; // 0.2 s on top of the Java ring
    return true;
}

int UsbDacEngine::write(const uint8_t* data, size_t length) {
    std::lock_guard<std::mutex> lock(mutex_);
    if (!handle_ || !hardwareConfigured_ || gone_) return -1;
    const size_t inFrame = static_cast<size_t>(inputBits_ / 8) * 2;
    const size_t outFrame = pcmFrameBytes(activeAlt_.pcmFormat, 2);
    if (!isoStreamer_.isRunning()) ringBuffer_.discardFlushed();
    const size_t queued = ringBuffer_.availableRead();
    const size_t room = queued < targetBytes_ ? (targetBytes_ - queued) / outFrame : 0;
    const size_t frames = std::min(room, length / inFrame);
    if (frames > 0) {
        if (scratch_.size() < frames * outFrame) scratch_.resize(frames * outFrame);
        ringBuffer_.write(scratch_.data(), repackStereo(data, frames, inputBits_, activeAlt_.pcmFormat, scratch_.data()));
    }
    // streaming starts once half the target is there, so the first transfers are not silence
    if (!isoStreamer_.isRunning() && ringBuffer_.availableRead() >= targetBytes_ / 2) {
        if (started_) return -1; // it ran and ended by itself: unplugged
        std::string error;
        if (!isoStreamer_.start(ctx_, handle_, profile_.usbSpeed, activeAlt_, activeSampleRate_, &ringBuffer_, targetBytes_,
                                !isQualcommPlatform_, error)) {
            gone_ = true;
            return -1;
        }
        started_ = true;
    }
    return static_cast<int>(frames * inFrame);
}

void UsbDacEngine::setPaused(bool paused) {
    isoStreamer_.setPaused(paused);
}

void UsbDacEngine::flush() {
    std::lock_guard<std::mutex> lock(mutex_);
    ringBuffer_.flush();
}

void UsbDacEngine::stop() {
    std::lock_guard<std::mutex> lock(mutex_);
    isoStreamer_.stop();
    ringBuffer_.reset();
    if (handle_ && hardwareConfigured_) resetAllStreamingInterfacesToAlt0Locked();
    hardwareConfigured_ = false;
}

EngineStats UsbDacEngine::stats() const {
    std::lock_guard<std::mutex> lock(mutex_);
    EngineStats s;
    s.stream = isoStreamer_.telemetry();
    s.rateConfirmed = rateConfirmed_;
    s.bits = hardwareConfigured_ ? activeAlt_.bitResolution : 0;
    return s;
}

} // namespace bitperfect
