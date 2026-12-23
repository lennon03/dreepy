// The native parts of the USB driver that need no USB, on this machine (web/android/usb.native.test.ts): the descriptor parser with
// made-up DACs, the integer repacking, the ring and the packet pacer. The parser cases are from
// github.com/AnnChongS/BitPerfect-Android-DAC, bitperfect-usb-bridge, test_uac_parser.cpp, commit 8f4eedd (MIT, THIRD_PARTY.md).
#include "pcm_converter.h"
#include "spsc_ring_buffer.h"
#include "uac_constants.h"
#include "uac_parser.h"
#include "usb_iso_streamer.h"

#include <cassert>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <iostream>
#include <vector>

using namespace bitperfect;
using namespace bitperfect::uac;

static void pushLe16(std::vector<uint8_t>& v, uint16_t val) {
    v.push_back(static_cast<uint8_t>(val & 0xFF));
    v.push_back(static_cast<uint8_t>((val >> 8) & 0xFF));
}

static void pushLe24(std::vector<uint8_t>& v, uint32_t val) {
    v.push_back(static_cast<uint8_t>(val & 0xFF));
    v.push_back(static_cast<uint8_t>((val >> 8) & 0xFF));
    v.push_back(static_cast<uint8_t>((val >> 16) & 0xFF));
}

static void pushLe32(std::vector<uint8_t>& v, uint32_t val) {
    v.push_back(static_cast<uint8_t>(val & 0xFF));
    v.push_back(static_cast<uint8_t>((val >> 8) & 0xFF));
    v.push_back(static_cast<uint8_t>((val >> 16) & 0xFF));
    v.push_back(static_cast<uint8_t>((val >> 24) & 0xFF));
}

static void testUac1DiscreteAndFeatureUnit() {
    // Build synthetic UAC 1.0 AudioControl extra buffer:
    // HEADER + INPUT_TERMINAL(USB Streaming ID=1) + FEATURE_UNIT(ID=2, src=1) + OUTPUT_TERMINAL(HP ID=3, src=2)
    std::vector<uint8_t> ac;
    // AC HEADER (9 bytes, 1 streaming interface #1)
    ac.insert(ac.end(), {9, DT_CS_INTERFACE, AC_HEADER, 0x00, 0x01, 0x28, 0x00, 1, 1});
    // AC INPUT_TERMINAL (12 bytes): ID=1, USB Streaming (0x0101), 2ch
    ac.insert(ac.end(), {12, DT_CS_INTERFACE, AC_INPUT_TERMINAL, 1, 0x01, 0x01, 0, 2, 0x03, 0x00, 0, 0});
    // AC FEATURE_UNIT (10 bytes): ID=2, src=1, bControlSize=1, master=Mute|Vol(0x03), L=Vol(0x02), R=Vol(0x02), iFeature=0
    ac.insert(ac.end(), {10, DT_CS_INTERFACE, AC_FEATURE_UNIT, 2, 1, 1, 0x03, 0x02, 0x02, 0});
    // AC OUTPUT_TERMINAL (9 bytes): ID=3, Headphones (0x0302), src=2
    ac.insert(ac.end(), {9, DT_CS_INTERFACE, AC_OUTPUT_TERMINAL, 3, 0x02, 0x03, 0, 2, 0});

    DacDeviceProfile profile{};
    profile.vendorId = 0x1234;
    profile.productId = 0x5678;
    profile.productName = "Test UAC1 DAC";
    profile.uacVersion = UacVersion::Uac1;
    profile.topology.controlInterfaceNumber = 0;

    UacParser::parseAudioControlExtra(ac.data(), static_cast<int>(ac.size()), UacVersion::Uac1, profile.topology);

    assert(profile.topology.bcdAdc == 0x0100);
    assert(profile.topology.inputTerminals.size() == 1);
    assert(profile.topology.outputTerminals.size() == 1);
    assert(profile.topology.featureUnits.size() == 1);
    assert(profile.topology.featureUnits[0].masterMute);
    assert(profile.topology.featureUnits[0].masterVolume);
    assert(profile.topology.featureUnits[0].channelVolume);
    assert(profile.topology.featureUnits[0].numLogicalChannels == 2);

    // Build synthetic UAC 1.0 AudioStreaming extra buffer:
    // AS_GENERAL (7B, terminalLink=1, wFormatTag=PCM 0x0001) + FORMAT_TYPE_I (S24_3LE, 4 discrete rates)
    std::vector<uint8_t> as;
    as.insert(as.end(), {7, DT_CS_INTERFACE, AS_GENERAL, 1, 1, 0x01, 0x00});
    // FORMAT_TYPE_I: bLength = 8 + 4*3 = 20, 2ch, subslot=3, bits=24, bSamFreqType=4
    as.insert(as.end(), {20, DT_CS_INTERFACE, AS_FORMAT_TYPE, FORMAT_TYPE_I, 2, 3, 24, 4});
    pushLe24(as, 44100);
    pushLe24(as, 48000);
    pushLe24(as, 88200);
    pushLe24(as, 96000);

    std::vector<uint8_t> epExtra = {7, DT_CS_ENDPOINT, EP_GENERAL, 0x01, 0, 0, 0};

    AudioStreamAltSetting alt{};
    alt.interfaceNumber = 1;
    alt.altSetting = 1;
    alt.version = UacVersion::Uac1;
    alt.direction = StreamDirection::PlaybackOut;
    alt.dataEndpointAddr = 0x01;
    alt.syncType = EndpointSyncType::Asynchronous;
    alt.hasFeedbackEndpoint = true;
    alt.feedbackEndpointAddr = 0x81;

    UacParser::parseAudioStreamingExtra(as.data(), static_cast<int>(as.size()), UacVersion::Uac1, alt);
    UacParser::parseAudioEndpointExtra(epExtra.data(), static_cast<int>(epExtra.size()), UacVersion::Uac1, alt);

    assert(alt.isPcm);
    assert(alt.pcmFormat == PcmFormat::S24_3LE);
    assert(alt.channels == 2);
    assert(alt.uac1SamplingFreqControl);
    assert((alt.sampleRates == std::vector<uint32_t>{44100, 48000, 88200, 96000}));

    profile.playbackAltSettings.push_back(alt);
    UacParser::resolveTopology(profile);

    assert(profile.hasPlaybackFeatureUnit);
    assert(profile.playbackFeatureUnit.id == 2);

    std::cout << "[PASS] testUac1DiscreteAndFeatureUnit\n";
}

static void testUac1ContinuousRates() {
    std::vector<uint8_t> as;
    as.insert(as.end(), {7, DT_CS_INTERFACE, AS_GENERAL, 1, 0, 0x01, 0x00});
    // Continuous range: 44100 .. 192000 Hz, S16_LE
    as.insert(as.end(), {14, DT_CS_INTERFACE, AS_FORMAT_TYPE, FORMAT_TYPE_I, 2, 2, 16, 0});
    pushLe24(as, 44100);
    pushLe24(as, 192000);

    AudioStreamAltSetting alt{};
    alt.version = UacVersion::Uac1;
    UacParser::parseAudioStreamingExtra(as.data(), static_cast<int>(as.size()), UacVersion::Uac1, alt);

    assert(alt.pcmFormat == PcmFormat::S16_LE);
    assert(alt.continuousRate);
    assert(alt.minSampleRate == 44100);
    assert(alt.maxSampleRate == 192000);
    assert((alt.sampleRates == std::vector<uint32_t>{44100, 48000, 88200, 96000, 176400, 192000}));

    std::cout << "[PASS] testUac1ContinuousRates\n";
}

static void testUac2DualClockSelectorAndTopology() {
    // UAC 2.0 AudioControl:
    // HEADER + CS#40 (44.1k family) + CS#41 (48k family) + CX#42 (pins=[40, 41])
    // + IT#1 (USB Streaming, bCSourceID=42) + FU#5 (src=1, Master Vol+Mute RW) + OT#3 (HP, src=5)
    std::vector<uint8_t> ac;
    // AC HEADER (9 bytes, bcdADC=0x0200)
    ac.insert(ac.end(), {9, DT_CS_INTERFACE, AC_HEADER, 0x00, 0x02, 0x01, 0x50, 0x00, 0x00});
    // CLOCK_SOURCE #40 (8 bytes): internal programmable (0x03), freq RW (0x03) | valid RO (0x04) = 0x07
    ac.insert(ac.end(), {8, DT_CS_INTERFACE, AC_CLOCK_SOURCE, 40, 0x03, 0x07, 0, 0});
    // CLOCK_SOURCE #41 (8 bytes)
    ac.insert(ac.end(), {8, DT_CS_INTERFACE, AC_CLOCK_SOURCE, 41, 0x03, 0x07, 0, 0});
    // CLOCK_SELECTOR #42 (9 bytes): 2 pins -> [40, 41], bmControls=0x03 (RW)
    ac.insert(ac.end(), {9, DT_CS_INTERFACE, AC_CLOCK_SELECTOR, 42, 2, 40, 41, 0x03, 0});
    // INPUT_TERMINAL #1 (17 bytes): USB Streaming (0x0101), bCSourceID=42, 2ch
    ac.insert(ac.end(), {17, DT_CS_INTERFACE, AC_INPUT_TERMINAL, 1, 0x01, 0x01, 0, 42, 2, 0x03, 0, 0, 0, 0, 0, 0, 0});
    // FEATURE_UNIT #5 (18 bytes = 5 + 3*4 + 1): src=1, Master=MuteRW(0x03)|VolRW(0x0C)=0x0F, ch1=0, ch2=0
    ac.insert(ac.end(), {18, DT_CS_INTERFACE, AC_FEATURE_UNIT, 5, 1});
    pushLe32(ac, 0x0000000Fu); // Master: Mute RW + Volume RW
    pushLe32(ac, 0x00000000u); // Ch 1
    pushLe32(ac, 0x00000000u); // Ch 2
    ac.push_back(0);           // iFeature
    // OUTPUT_TERMINAL #3 (12 bytes): Headphones (0x0302), src=5, bCSourceID=42
    ac.insert(ac.end(), {12, DT_CS_INTERFACE, AC_OUTPUT_TERMINAL, 3, 0x02, 0x03, 0, 5, 42, 0, 0, 0});

    DacDeviceProfile profile{};
    profile.vendorId = 0x2972;
    profile.productId = 0x0047;
    profile.productName = "Mock Dual-Oscillator UAC2 DAC";
    profile.usbSpeedName = "High Speed (480 Mbps)";
    profile.uacVersion = UacVersion::Uac2;
    profile.topology.controlInterfaceNumber = 0;

    UacParser::parseAudioControlExtra(ac.data(), static_cast<int>(ac.size()), UacVersion::Uac2, profile.topology);

    assert(profile.topology.clockSources.size() == 2);
    assert(profile.topology.clockSelectors.size() == 1);
    assert(profile.topology.featureUnits.size() == 1);
    assert(profile.topology.featureUnits[0].masterVolume);
    assert(profile.topology.featureUnits[0].masterMute);

    // Simulate UAC2 RANGE response for CS#40 (44.1k, 88.2k, 176.4k)
    std::vector<uint8_t> range40;
    pushLe16(range40, 3);
    for (uint32_t r : {44100u, 88200u, 176400u}) {
        pushLe32(range40, r);
        pushLe32(range40, r);
        pushLe32(range40, 0);
    }
    bool ok40 = UacParser::parseUac2ClockRangeResponse(
        range40.data(), static_cast<int>(range40.size()),
        profile.topology.clockSources[0].supportedRates,
        profile.topology.clockSources[0].continuousRange,
        profile.topology.clockSources[0].minRate,
        profile.topology.clockSources[0].maxRate
    );
    assert(ok40);

    // Simulate UAC2 RANGE response for CS#41 (48k, 96k, 192k)
    std::vector<uint8_t> range41;
    pushLe16(range41, 3);
    for (uint32_t r : {48000u, 96000u, 192000u}) {
        pushLe32(range41, r);
        pushLe32(range41, r);
        pushLe32(range41, 0);
    }
    bool ok41 = UacParser::parseUac2ClockRangeResponse(
        range41.data(), static_cast<int>(range41.size()),
        profile.topology.clockSources[1].supportedRates,
        profile.topology.clockSources[1].continuousRange,
        profile.topology.clockSources[1].minRate,
        profile.topology.clockSources[1].maxRate
    );
    assert(ok41);

    // UAC 2.0 AudioStreaming extra: AS_GENERAL (16B) + FORMAT_TYPE (6B, S32_LE)
    std::vector<uint8_t> as;
    as.insert(as.end(), {16, DT_CS_INTERFACE, AS_GENERAL, 1, 0, FORMAT_TYPE_I});
    pushLe32(as, UAC2_FORMAT_PCM);
    as.insert(as.end(), {2, 0x03, 0, 0, 0, 0}); // 2ch, FL|FR
    as.insert(as.end(), {6, DT_CS_INTERFACE, AS_FORMAT_TYPE, FORMAT_TYPE_I, 4, 32});

    AudioStreamAltSetting alt{};
    alt.interfaceNumber = 1;
    alt.altSetting = 1;
    alt.version = UacVersion::Uac2;
    alt.direction = StreamDirection::PlaybackOut;
    alt.dataEndpointAddr = 0x01;
    alt.maxPacketSizeRaw = 0x0200;
    alt.maxPacketBytesPerInterval = 512;
    alt.interval = 1;
    alt.syncType = EndpointSyncType::Asynchronous;
    alt.hasFeedbackEndpoint = true;
    alt.feedbackEndpointAddr = 0x81;
    alt.feedbackMaxPacketSize = 4;

    UacParser::parseAudioStreamingExtra(as.data(), static_cast<int>(as.size()), UacVersion::Uac2, alt);
    assert(alt.pcmFormat == PcmFormat::S32_LE);
    assert(alt.channels == 2);

    profile.playbackAltSettings.push_back(alt);
    UacParser::resolveTopology(profile);

    assert(profile.hasPlaybackFeatureUnit);
    assert(profile.playbackFeatureUnit.id == 5);
    const auto& resolvedAlt = profile.playbackAltSettings[0];
    assert(resolvedAlt.clockSelectorId == 42);
    assert((resolvedAlt.sampleRates == std::vector<uint32_t>{44100, 48000, 88200, 96000, 176400, 192000}));

    bool found441Route = false;
    bool found96Route = false;
    for (const auto& route : resolvedAlt.rateClockRoutes) {
        if (route.sampleRate == 44100 && route.clockSourceId == 40 && route.clockSelectorPin == 1) {
            found441Route = true;
        }
        if (route.sampleRate == 96000 && route.clockSourceId == 41 && route.clockSelectorPin == 2) {
            found96Route = true;
        }
    }
    assert(found441Route && found96Route);

    std::string report = UacParser::formatDiagnosticReport(profile);
    assert(report.find("UAC 2.0") != std::string::npos);
    assert(report.find("S32_LE") != std::string::npos);

    std::cout << "[PASS] testUac2DualClockSelectorAndTopology\n";
}

static void testMalformedDescriptorsDoNotCrash() {
    uint8_t zeroLen[] = {0, DT_CS_INTERFACE, AC_HEADER, 0};
    AudioTopology topo{};
    UacParser::parseAudioControlExtra(zeroLen, sizeof(zeroLen), UacVersion::Uac2, topo);

    uint8_t truncated[] = {20, DT_CS_INTERFACE, AS_GENERAL, 1, 2};
    AudioStreamAltSetting alt{};
    UacParser::parseAudioStreamingExtra(truncated, sizeof(truncated), UacVersion::Uac2, alt);

    std::vector<uint32_t> rates;
    bool cont = false;
    uint32_t minR = 0, maxR = 0;
    uint8_t badRange[] = {5, 0, 1, 2};
    assert(!UacParser::parseUac2ClockRangeResponse(badRange, sizeof(badRange), rates, cont, minR, maxR));

    std::cout << "[PASS] testMalformedDescriptorsDoNotCrash\n";
}

// Random and truncated descriptors, under AddressSanitizer
static void testNoise() {
    std::srand(1);
    for (int n = 0; n < 200000; ++n) {
        std::vector<uint8_t> d(static_cast<size_t>(std::rand() % 64));
        for (auto& b : d) b = static_cast<uint8_t>(std::rand());
        if (d.size() > 2) {
            d[0] = static_cast<uint8_t>(std::rand() % (d.size() + 2));
            d[1] = n % 3 ? DT_CS_INTERFACE : DT_CS_ENDPOINT;
            d[2] = static_cast<uint8_t>(std::rand() % 14);
        }
        const UacVersion v = n % 2 ? UacVersion::Uac2 : UacVersion::Uac1;
        DacDeviceProfile p{};
        AudioStreamAltSetting alt{};
        alt.version = v;
        UacParser::parseAudioControlExtra(d.data(), static_cast<int>(d.size()), v, p.topology);
        UacParser::parseAudioStreamingExtra(d.data(), static_cast<int>(d.size()), v, alt);
        UacParser::parseAudioEndpointExtra(d.data(), static_cast<int>(d.size()), v, alt);
        p.playbackAltSettings.push_back(alt);
        UacParser::resolveTopology(p);
        std::vector<uint32_t> rates;
        bool cont;
        uint32_t lo, hi;
        UacParser::parseUac2ClockRangeResponse(d.data(), static_cast<int>(d.size()), rates, cont, lo, hi);
    }
    std::cout << "[PASS] testNoise\n";
}

// Every 16-bit sample and a spread of 24-bit ones keep their value in every DAC layout that holds them
static void testRepack() {
    for (int bits : {16, 24, 32}) {
        const int width = bits / 8;
        for (auto dst : {PcmFormat::S16_LE, PcmFormat::S24_3LE, PcmFormat::S24_LE_32, PcmFormat::S32_LE}) {
            const int room = dst == PcmFormat::S16_LE ? 16 : dst == PcmFormat::S32_LE ? 32 : 24;
            if (room < bits) continue;
            const int step = bits == 16 ? 1 : bits == 24 ? 251 : 65521;
            std::vector<int64_t> values;
            for (int64_t v = -(1LL << (bits - 1)); v < (1LL << (bits - 1)); v += step) values.push_back(v);
            values.push_back((1LL << (bits - 1)) - 1);
            if (values.size() % 2) values.push_back(0);
            std::vector<uint8_t> in(values.size() * width), out(values.size() * pcmBytesPerSample(dst));
            for (size_t i = 0; i < values.size(); ++i)
                for (int b = 0; b < width; ++b) in[i * width + b] = static_cast<uint8_t>(values[i] >> (8 * b));
            assert(repackStereo(in.data(), values.size() / 2, bits, dst, out.data()) == out.size());
            const size_t to = pcmBytesPerSample(dst);
            for (size_t i = 0; i < values.size(); ++i) {
                uint32_t raw = 0;
                for (size_t b = 0; b < to; ++b) raw |= static_cast<uint32_t>(out[i * to + b]) << (8 * b + (4 - to) * 8);
                if (dst == PcmFormat::S24_LE_32) assert(out[i * to] == 0);
                assert(static_cast<int32_t>(raw) == static_cast<int32_t>(static_cast<uint32_t>(values[i]) << (32 - bits)));
            }
        }
    }
    std::cout << "[PASS] testRepack\n";
}

static void testRingFlush() {
    SpscRingBuffer ring(65536);
    uint8_t a[4] = {1, 2, 3, 4}, b[4] = {5, 6, 7, 8}, got[8] = {0};
    ring.write(a, 4);
    ring.flush();
    ring.write(b, 4);
    ring.discardFlushed();
    assert(ring.read(got, 8) == 4 && std::memcmp(got, b, 4) == 0);
    ring.discardFlushed();
    assert(ring.availableRead() == 0);
    std::cout << "[PASS] testRingFlush\n";
}

// A second of packets is a second of frames, also at 44.1 kHz
static void testPacer() {
    for (uint32_t rate : {44100u, 48000u, 88200u, 192000u, 384000u}) {
        IsoPacketPacer pacer;
        pacer.configure(rate, 3, 1, 8, 1024, false);
        uint64_t bytes = 0;
        for (int i = 0; i < 8000; ++i) bytes += pacer.nextPacketBytes();
        assert(bytes == static_cast<uint64_t>(rate) * 8);
    }
    std::cout << "[PASS] testPacer\n";
}

int main() {
    testUac1DiscreteAndFeatureUnit();
    testUac1ContinuousRates();
    testUac2DualClockSelectorAndTopology();
    testMalformedDescriptorsDoNotCrash();
    testNoise();
    testRepack();
    testRingFlush();
    testPacer();
    return 0;
}
