# Bit-perfect playback through the helper

Status: studied, not built. Building waits for the UI/UX audit work (`claude/intelligent-bardeen-ity2t9`), which changes the player engine, store and helper code this plan touches. Re-check the plan against it first.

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

## Bridge (ours)

- A small Rust program started by the helper (C# on Windows, Bun on Linux). The helper keeps the port and its Host and Origin checks.
- The page has no file paths, so it sends the file's bytes to the helper. Rust decodes with Symphonia (same version as upstream) and feeds `OutputStream::consume_from`.
- Play, pause, seek and next go to the helper; position, format and status come back over the existing WebSocket.
- Shipping: one download per system as today, the Rust program inside or beside it; CI builds it.

## What the player must say and do

- Windows and Linux only. Upstream has no macOS exclusive mode.
- While on: no boost, EQ, even loudness, BRIR or player volume, and Equalizer APO is bypassed. Other apps cannot use the device (Windows).
- Loudness is set on the DAC or amp. The system volume may not apply, so output can be much louder than before: ask before switching on, and say so.
- Atmos songs stay on the web path.
- Show "Bit-perfect" only when the status checks pass, otherwise the reason.
- To check while building: what the visualiser can follow without the page playing sound.
