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

`Processor(sampleRate, channels)`: `apply`, `applyNow` (no ramp: a song following without a gap), `setLab`, `setImpulseResponse`, `setConvolutionEnabled`, `reset`,
`isTransparent`, `process(bytes)`. From C++ use `processor.handle()` with `dreepy_processor_process_f32` (in place, no
copies, never blocks on the settings thread); link `libdreepy_core.so`.

A new sample rate or channel count needs a new `Processor`.

## Measuring songs

`LoudnessMeter(sampleRate, channels)`: `push(bytes)` while decoding, `finish()` gives LUFS, the track gain to -18 LUFS and
the true peak. Store all three and pass them back as `TrackLevel` and `peakDb`.

The loudness lab (experimental, off by default): `LoudnessAnalyzer` makes a song's profile once
(`loudnessProfileToJson` to keep it). While `activeLoudnessLab(settings)` is not null and the profile is known:

- mode `ISO_STATIC` and up: use `profile.isoLufs` for the song's level (`TrackLevel(trackGainDb = referenceLufs() - isoLufs,
  loudnessLufs = isoLufs)`);
- mode `HYBRID`: give `computeLevel` the settings with `volumeEqEnabled = false`;
- modes `DYNAMIC` and `HYBRID`: about ten times a second `processor.setLab(lab.tick(LabTick(...)), 0.12)` (0 for the first
  one of a song, 0.1 when it returns null);
- pass `HeadroomChain(labGain = true)` in `DYNAMIC` and `HYBRID`.

## Atmos

`hrtfAssets()` lists the head models. One with an empty `url` is inside the library (`bundledHrtf`); the app downloads and
keeps the others, and `hrtfValid` checks them. `AtmosDecoder(mode, hrtf)` takes one MP4 sample of an `ec-3` track per
`decode` call and gives stereo float32; `hrtf` may be null for stereo and for the bundled head. A binaural result is already
rendered for headphones: `setConvolutionEnabled(false)` for it. After `drain`, call `reset` before decoding again. The first
access unit's sound comes out one call late.

## Head tracking

`head::HeadTracker` turns the phone's quaternions into the head's pose (mounting, recentring, easing back when they stop);
`head::Datagram` is the wire protocol's bytes. `atmos::Decoder::new_tracked` makes a binaural decoder whose listener turns,
with OpenJOC's own listener orientation: `set_orientation`, then `pull` 256 frames at a time and `push` the next access unit
when `pull` gives nothing (or call `decode`, which pulls a whole unit). `Decoder::new` is as before. The KU100 and KEMAR
heads need the feature `head-tracking-builtin`. These are not in the UniFFI or C interfaces.

## Room file

`processor.setImpulseResponse(wavBytes)` (a WAV with 4, 2 or 1 channels); `impulseResponseInfo(wav)` tells what a file is.
It adds no latency. It takes a moment: call it off the main thread.

## What is not here

Library, tags, lyrics, scrobbling, playlists and sync are each app's own. The web's tab capture loudness estimate and the
Equalizer APO tables are dropped with those features.
Merging settings between two windows is gone, and keys a newer version wrote into the settings JSON are not kept.

## Tests

`cargo test --release` (128 tests, with the web version's check values).
