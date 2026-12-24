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
| `sync/` | phone sync over Wi-Fi: the server (`SyncServer.java`) and the phone's answers | |
| `ui/` | Compose screens | |
| `AppGraph.kt` | one of each, made once | |

`media/*.java`, `sync/SyncServer.java` and `usb/*.java` are the old app's plain Java, unchanged: the tests in `web/android/`
and `web/core/sync/` still compile them. Do not move or remove them until an equivalent test under `android/` exists.

## Rules
- Only `android/` changes. `core/` and `web/` are read only; ask for core additions through the head thread.
- The contract files change only by adding; say so in the report.
- Nothing counts as working on real audio hardware until a person has run it. Say what was not tested.
- Never play audio or open a real audio device while testing.
- No data is carried over from the Capacitor app (the user, 2026-12-24): build no migration.
