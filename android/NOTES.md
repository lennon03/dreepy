# Android app: how it is put together

Native Kotlin and Jetpack Compose (the plan: `../docs/next/NATIVE.md`). The Capacitor app it replaces is in git history:
`git show f82429c:android/...` shows its Java; `web/android/` and the shared web code are the behaviour to match.

## Build
`MAVEN_MIRROR=1 tools/setup-sdk.sh` once (leave the variable out where Maven Central works), then
`export ANDROID_HOME=/opt/android-sdk MAVEN_MIRROR=1; ./gradlew :app:assembleDebug :app:testDebugUnitTest`.
The Gradle build compiles `../core` for each ABI (cargo-ndk) and writes its Kotlin bindings; both stay in `app/build`.
No emulator runs in the cloud (no KVM): UI is checked with Robolectric and Roborazzi pictures (`ThemeSmokeTest`), which
is not the same as a phone. Unit tests load the host build of the core through JNA, so they run the real math.

## Parts (`app/src/main/java/app/dreepy/player/`)
| Package | What | Contract |
|---|---|---|
| `library/` | folders, scanning, tags, media index, covers, lyrics, playlists, plays, grouping and sorting | `Library.kt`, `Model.kt` |
| `playback/` | decode, processor, queue, outputs, media session and service, test song, measuring, waveform, Atmos | `Player.kt`, `AudioOutput.kt` |
| `usb/` | USB DAC output: the bit-perfect mixer route and the driver | `playback/UsbOutput.kt` |
| `sound/` | the core's settings, saved; the level (`SoundStore.live`); the phone's volume; head models; the room file | `SoundStore.kt`, `HeadModels.kt`, `RoomStore.kt` |
| `sync/` | phone sync over Wi-Fi: SafTree (storage), PhoneApp (the answers to `SyncServer.java`), SyncSession (the server while `ui/sync` is in front) | |
| `head/`, `ui/head/` | the phone as a head tracker for the computer: UDP (`docs/next/SYNC_AND_HEAD.md`) and the motion sensor | |
| `ui/` | Compose screens; the controls all of them use are in `ui/common/Kit.kt` and `Ui.kt`, the animations' switches in `Motion.kt` | |
| `AppGraph.kt` | one of each, made once | |

`media/*.java` and `sync/SyncServer.java` are the old app's plain Java (one change: `SyncServer` no longer needs Android 13): the tests in `web/android/`
and `web/core/sync/` still compile them. Do not move or remove them until an equivalent test under `android/` exists.

## USB DAC output (`usb/`)
`UsbOutputImpl` picks the route (`Route`) and keeps the safety rules; `Stream` feeds an `Output` from a ring, and its
`write` holds the player back. `AndroidMixer` is Android 14's bit-perfect mixer, `UpstreamDriver` and `EngineOutput` are our driver over
BitPerfect-Android-DAC's code (`tools/sync-usb-upstream.sh`; never edit `com/bitperfect/` or `cpp/upstream/`). The player calls `UsbOutput.takeHold()` after
`open` returns null. Tests: `src/test/java/app/dreepy/player/usb/` (fake mixer and DAC) and `src/test/cpp` (needs g++).
None of it has run on a DAC.

## Library
`LibraryImpl` keeps folders, songs, playlists and blobs in SQLite (`LibraryDb.kt`); all of it is touched on one thread.
Tags: `media/Tags.java`, then Matroska and raw E-AC-3 readers here, then Android's own. The UI asks for
`mediaPermission()` before adding or rescanning a folder; the player calls `ensureRead()` before it plays or measures a
song. Grouping, sorting, search, lyrics parsing and the play counting rule are pure (`LibraryViews`, `PlayCounting`).

## ReplayGain into the files (`tags/`)
Off unless switched on (Library settings). `core/src/tagwrite` writes the tags (FLAC, Ogg Vorbis, Opus, MP3, M4A; only
additions, checked), `TagWriter` swaps the file in picked folders (new file beside it, read back, renamed; the old one is
removed last). Songs added one by one, mono and multichannel songs are left. Writing needs the folder's write permission
("Allow" opens the picker again). A written file is a changed one to the phone sync. Not tried with a real storage provider.

## Rules
- Only `android/` changes. `core/` and `web/` are read only; ask for core additions through the head thread.
- The contract files change only by adding; say so in the report.
- Nothing counts as working on real audio hardware until a person has run it. Say what was not tested.
- Never play audio or open a real audio device while testing.
- No data is carried over from the Capacitor app (the user, 2026-12-24): build no migration.

## Playback (`playback/`)
- `PlayerCore` holds the rules (queue, loading, gain kept while a song plays, restore, measuring ahead) behind small seams
  (`Ports.kt`), so they are unit tested on the JVM. `PlayerImpl` wires it to Android.
- `Engine` is the playback thread: `PcmSource` (MediaCodec, Atmos through the core, the test song) -> the core's
  `Processor` -> `AudioSink` (`TrackSink`, or the output the `OutputProvider` gives; a `pure` one skips the processor).
  Positions are what has left the sink, also across the A-B loop.
- `PlaybackService` is the media session and notification.
- Not tried on a phone: decoding, the AudioTrack output, focus, the service and notification, waveforms, Atmos seeking.

`tools/head-phone.sh` runs the app's real head tracking code as a fake phone on a computer (needs only a JDK), for testing the
computer's end; its commands are at the top of `tools/head-phone/Phone.kt`.
