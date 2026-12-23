# Bit-perfect playback through the helper

Status: built (see ARCHITECTURE.md and docs/guide/bit-perfect.md). Tested with the silent device, and briefly on one real DAC on Windows (see Direct to DAC below); **nothing has played on a real DAC on Linux**. The UI/UX audit branch (`claude/intelligent-bardeen-ity2t9`) was not merged when this was built: it changes the player engine and store too, so expect conflicts there.

Open: a run on real hardware (Windows and Linux), gapless playback (the next song is only sent when one ends), media keys and the visualiser while the browser is silent, resampling (Hummingbird has a resampler we do not use), and Android, which needs an output path of its own (the copied code covers Windows and Linux).

## Why the helper, not the web page

- Hummingbird's bit-perfect mode takes the device exclusively (WASAPI on Windows, ALSA on Linux). A page has no such call. Its Rust audio library (cpal) does compile to WASM, but its web backend is an `AudioContext` with 32-bit float.
- WebUSB cannot drive a USB DAC. The spec lists Audio (0x01) as a protected interface class, and Chrome refuses to claim it. Extensions are not exempt (only old Chrome Apps). Isolated Web Apps with `usb-unrestricted` are, which a normal site or PWA is not.
- Measured in Chromium 159 (inside the page only, not at the device): 24-bit WAV and FLAC come through `AudioContext` 100% unchanged when the context rate equals the file rate and every gain is 1. Another rate or gain 0.99 changes the samples. The browser and the system mixer still sit after that, so the page cannot promise bit-perfect.

## Decided

The user chose the helper. We write the bridge. The code that feeds the DAC stays in parity with Hummingbird, so later upstream fixes can be taken over.

## Parity

- Copy from https://github.com/hummingbird-player/hummingbird (Apache-2.0), starting at commit `9affb90`, **byte-identical**: `src/devices.rs`, `src/devices/`, `src/media/pipeline.rs`, `src/media/playback.rs`.
- Never edit the copied files. Stand-ins of our own supply what they expect from the app: `toasts` (`Toast::error`, `.persistent()`, `emit_toast`), a `cntp_i18n` crate with `tr!`, `util::make_unknown_error!`, and `test_support::alloc_guard` for tests.
- A sync script records the upstream commit, shows the upstream diff and copies the files.
- Add the licence and a `THIRD_PARTY.md` entry.

Tried in a throwaway crate: the copied files compile unchanged for `x86_64-unknown-linux-gnu` and pass a check for `x86_64-pc-windows-gnu` (not linked or run). Upstream's tests: 72 passed, 6 hardware tests ignored. Nothing has played on a real DAC. Linux needs `libasound2-dev`, `libpipewire-0.3-dev`, `libdbus-1-dev`, `clang`.

The bit-perfect status logic lives in upstream's `src/playback/thread/audio_engine.rs` (`bit_perfect_status`), tied to their app. The bridge re-implements the same checks; the sync script should flag changes there too.

## Direct to DAC

The page's finished sound (after every effect and the volume) goes live to the same program, which plays it in exclusive mode.

- Page: `AudioContext.setSinkId({type:"none"})`, an AudioWorklet in place of the speakers, a worker with the socket to `/ws/output` (10 ms chunks of float32 stereo; same origin check as before).
- Program: a jitter buffer held at 80 ms, a slow PI loop on its fill, a 128-tap windowed-sinc resampler (which also covers a device without the context's rate: the device is opened at the context's rate where it can), TPDF dither at 16 bit and below. Faded over 5 ms at every start, stop, seek and gap.
- Measured in simulation (clocks off by up to ±300 ppm, 25 ms jitter, 50 ms stalls, 15 minutes): no underrun or drop after the start, fill 31 to 102 ms. Resampler error at least 108 dB below the tone. About 125 to 135 ms delay with the silent device.
- Windows exclusive mode goes past Equalizer APO, ALSA `hw` past EasyEffects and PipeWire. Whole computer mode has no player, so effects cannot be applied twice. macOS has no exclusive output here: off.

**The system volume.** Tested on hardware (Windows, Moondrop DAWN PRO2 USB DAC, 44.1 kHz/24-bit exclusive): a first build lowered Dreepy's own volume by the system volume on entering, assuming the system volume no longer applies. It was much quieter and Dreepy's slider dropped far: the DAC has a hardware volume that Windows keeps driving in exclusive mode (the Windows slider works in Bit-perfect), so it was counted twice. Now the system volume keeps working and Dreepy's slider never moves by itself:

- `IAudioEndpointVolume::QueryHardwareSupport` of the endpoint that was opened (the program says its id). Hardware volume / mute: the device applies it. Else the helper does: the endpoint's dB and mute as a gain in the live path, after the buffer and before dither, ramped, never above 0 dB. Volume and mute are decided apart, anew at every opening; nothing goes out before the gain is known.
- Cannot be read or asked: -40 dB (or the system volume where that is lower), and the card says so. A reading that fails later holds the gain.
- Linux: exclusive ALSA goes past PipeWire and whether the card's mixer follows cannot be told, so the helper applies the sink's volume. PipeWire drops the sink while the card is held; the default sink's changes are then followed down and back, not above the last own reading.
- Strict Bit-perfect has no gain anywhere (tested bit-identical).

Open: the new volume handling on the real PC (does the DAWN PRO2 report a hardware volume; a device without one; a chosen device that is not the default); a real DAC on Linux (finding a chosen card's sink in `pactl list sinks` is untested there); how a browser that freezes a hidden tab behaves.
