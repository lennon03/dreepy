# dreepy-core: the public interface

One Rust crate with Dreepy's audio math and processing. The desktop app uses it as a path dependency; Android uses it through
UniFFI (settings and math) and a small C ABI (processing from C++).

The source of truth is the code: `src/types.rs` (data), `src/api.rs` (functions), `src/objects.rs` (stateful objects),
`include/dreepy_core.h` (C ABI). Kotlin names are UniFFI's usual ones (`compute_level` -> `computeLevel`, `gain_db` ->
`gainDb`, `FilterType::Lsq` -> `FilterType.LSQ`), package `app.dreepy.core`.

Keep it stable: add, do not rename or remove, without telling the other threads.

## Android build

```sh
# libraries for the APK (needs the NDK, `cargo install cargo-ndk`, `rustup target add aarch64-linux-android x86_64-linux-android`)
cd core && cargo ndk -t arm64-v8a -t x86_64 -o ../android/app/src/main/jniLibs build --release
# Kotlin bindings, written from a host build of the same source
core/build-kotlin.sh <a generated source dir>
```

Gradle needs `net.java.dev.jna:jna:<5.x>@aar`. Both outputs are generated: do not commit them.

## Conventions

- Levels and gains are dB. `sample_rate` in Hz.
- PCM across UniFFI is a `ByteArray` of interleaved float32, little endian. No `List<Float>` anywhere in an audio path.
- Settings are values: `switchProfile(settings, id)` gives new settings. Keep the old value for Undo.
- Persist with `settingsToJson` / `settingsFromJson`. The JSON is the web version's, so its export files and stored settings
  can be read. `settingsFromJson` never fails.
- Android's host volume limit is 100: pass it to `defaultSettings(100.0)`, `settingsFromJson(json, 100.0)`, `readExport(text, 100.0)`.
- After editing groups or fixed filters, call `forkBuiltin(settings, newId)` (the built-in profile's sound is never edited).

## The path of a volume change (both apps)

```kotlin
val result = computeLevel(LevelInput(
    settings = settings,
    systemVolumeDb = phoneVolumeDb ?: unreadSystemDb(settings),   // Android: the boost follows the phone volume
    track = TrackLevel(trackGainDb = song.gain, loudnessLufs = song.lufs),
    sampleRate = 48000.0,
    peakDb = headroomPeakDb(song.peakDb, HeadroomChain(multichannel = song.channels > 2)),
    dacDb = dacVolumeDb,                                          // a USB DAC's own volume, when the app drives it
))
processor.apply(result, ApplyOptions())                           // and draw the graphs from the same result
```

## Processing

`Processor(sampleRate, channels)`: `apply`, `setLab`, `setImpulseResponse`, `setConvolutionEnabled`, `reset`,
`isTransparent`, `process(bytes)`. From C++ use `processor.handle()` with `dreepy_processor_process_f32` (in place, no
copies, never blocks on the settings thread); link `libdreepy_core.so`.

A new sample rate or channel count needs a new `Processor`.

## Measuring songs

`LoudnessMeter(sampleRate, channels)`: `push(bytes)` while decoding, `finish()` gives LUFS, the track gain to -18 LUFS and
the true peak. `LoudnessAnalyzer` + `LabPlayback` are the experimental loudness lab.

## Atmos

`hrtfAssets()` lists the head models (the app downloads and keeps them; `hrtfValid` checks them). `AtmosDecoder(mode, hrtf)`
takes one MP4 sample of an `ec-3` track per `decode` call and gives stereo float32. A binaural result is already rendered
for headphones: switch convolution off for it.

## What is not here

Library, tags, lyrics, scrobbling, playlists and sync are each app's own. The web's tab capture loudness estimate and the
Equalizer APO tables are dropped with those features. Head turning is not carried over (the plan drops the 3D visualiser).
