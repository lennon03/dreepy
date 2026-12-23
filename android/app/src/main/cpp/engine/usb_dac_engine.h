// From github.com/AnnChongS/BitPerfect-Android-DAC, bitperfect-usb-bridge, commit 8f4eedd (include/usb_dac_engine.h). MIT, (c) 2026
// BitPerfect Audio Contributors (THIRD_PARTY.md).
// Changed: kept the claiming, clock setup, volume requests and teardown. Removed: capture, sine test, traces to a file, drift
// servo. Added: finished PCM goes in with write(); the volume is read back; close() leaves the volume as it is (theirs set 0 dB).
#pragma once

#include "spsc_ring_buffer.h"
#include "uac_types.h"
#include "usb_iso_streamer.h"

#include <cstdint>
#include <mutex>
#include <set>
#include <string>
#include <utility>
#include <vector>

struct libusb_context;
struct libusb_device_handle;

namespace bitperfect {

struct EngineStats {
    StreamTelemetry stream;
    bool rateConfirmed = false; // the DAC said back the rate that was set
    int bits = 0;               // of the DAC's format
};

/** One DAC, claimed from Android, taking stereo PCM. Everything is guarded by one lock. */
class UsbDacEngine {
public:
    UsbDacEngine() = default;
    ~UsbDacEngine() { close(); }
    UsbDacEngine(const UsbDacEngine&) = delete;
    UsbDacEngine& operator=(const UsbDacEngine&) = delete;

    /** Takes the DAC behind Android's USB file descriptor. Silent: nothing is sent. */
    bool open(int fd, uint16_t vid, uint16_t pid, const std::string& name, bool qualcomm, std::string& error);
    void close();

    /** The stereo integer formats as (rate, bits). */
    std::set<std::pair<uint32_t, int>> formats() const;
    std::string report() const;

    /** min, max, res in 1/256 dB. False: the DAC has no volume control of its own. */
    bool volumeRange(int& min, int& max, int& res) const;
    /** True once the DAC has said the value back. */
    bool setVolume(int q88, std::string& error);

    /** Sets the DAC to the rate and width. Stops what was streaming. */
    bool configure(uint32_t rate, int bits, std::string& error);
    /** Whole frames of packed PCM in the width given to configure(). Returns the bytes taken, -1 when the DAC is gone. */
    int write(const uint8_t* data, size_t length);
    void setPaused(bool paused);
    void flush();
    /** Ends the streaming; the DAC stays claimed. */
    void stop();
    EngineStats stats() const;

private:
    bool initLibusbContext(std::string& outError);
    void claimAudioInterfacesLocked();
    int controlTransferAcLocked(uint8_t bmRequestType, uint8_t bRequest, uint16_t wValue, uint16_t wIndex, uint8_t* data,
                                uint16_t wLength, unsigned int timeoutMs);
    void closeLocked();
    bool configureHardwareLocked(const uac::AudioStreamAltSetting& alt, uint32_t sampleRate, std::string& outError);
    bool setUac2ClockRateLocked(const uac::AudioStreamAltSetting& alt, uint32_t sampleRate, uint32_t& outVerifiedRate,
                                std::string& outError);
    bool setUac1ClockRateLocked(const uac::AudioStreamAltSetting& alt, uint32_t sampleRate, uint32_t& outVerifiedRate,
                                std::string& outError);
    bool hasVolume() const;
    bool setVolumeLocked(int q88, std::string& error);
    void unmuteFeatureUnitLocked();
    void resetAllStreamingInterfacesToAlt0Locked();

    mutable std::mutex mutex_;
    libusb_context* ctx_ = nullptr;
    libusb_device_handle* handle_ = nullptr;
    std::vector<int> claimedInterfaces_;
    uac::DacDeviceProfile profile_;
    bool isQualcommPlatform_ = false;
    int volumeQ88_ = -20 * 256; // until the app says otherwise: never full level

    uac::AudioStreamAltSetting activeAlt_{};
    uint32_t activeSampleRate_ = 0;
    int inputBits_ = 0;
    bool hardwareConfigured_ = false;
    bool rateConfirmed_ = false;
    bool gone_ = false;
    bool started_ = false; // the streamer, since the last configure()
    size_t targetBytes_ = 0;
    std::vector<uint8_t> scratch_;
    SpscRingBuffer ringBuffer_{4u * 1024u * 1024u};
    UsbIsoStreamer isoStreamer_;
};

} // namespace bitperfect
