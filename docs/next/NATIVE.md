# Native rewrite: plan and rules for every thread

Decided by the user on 2026-12-24. This replaces the "no desktop app" and "PWA + extension + helper" rules elsewhere in the repo.

## What we are building
| Part | Folder | What |
|---|---|---|
| Core | `core/` | One Rust crate with all audio math and processing: volume boost, profiles, set-by-ear curve, filters, loudness. Used by desktop (path dependency) and Android (JNI/UniFFI). Port `shared/*.ts` behaviour, and port its tests and check values |
| Desktop | `desktop/` | Hummingbird plus our patch. Replaces the web version |
| Android | `android/` | Native Kotlin and Jetpack Compose. No web view, no Capacitor. Keeps the C++ USB DAC driver, phone sync server, tag reader and the features of today's app |

## Desktop: a patch, not a fork
An upstream Hummingbird update must be quick to take.
- Pin an upstream commit (start at `9affb90`, https://github.com/hummingbird-player/hummingbird) in one file. Do not commit upstream's source.
- Our code lives in its own files and crates under `desktop/`. Upstream files change only through small patches in `desktop/patches/`: hooks (one call, one menu entry), never logic.
- One script builds (fetch the pin, apply patches, add our files, `cargo build`). One script moves the pin and names every patch that no longer applies.
- Bit-perfect and output code are upstream's, unchanged. Our processing joins their playback chain next to their equalizer and their bit-perfect status must report it when it alters samples.
- Settings are pages in their settings window, built from their UI components.
- No Chrome tab capture, no Equalizer APO, no EasyEffects, no helper: audio is processed inside the player only.
- The boost follows the app's volume control. (Android follows the phone volume.)
- Keep Atmos playback with the normal native OpenJOC library from upstream, unpatched. Never use `vendor/openjoc` (our patched WebAssembly build for the web version) in the new apps.

## Dropped
- The 3D spatial visualiser.
- Phone sync from the computer side, for now (the website was that end). Android keeps its server code.

## Removal of the web version
`web/`, `extension/`, `helper/`, `server/`, Vercel files: remove only after both new apps work and the user says so. Until then they are the reference. Do not change them.

## Threads
- Everyone works on branch `claude/zealous-goodall-yu2615`, no other branch, no pull request.
- Commit small. Before each push: `git pull --rebase origin claude/zealous-goodall-yu2615`. Never force-push.
- Stay in your folders: desktop thread `core/`, `desktop/`; Android thread `android/`. Shared files (README, ARCHITECTURE, THIRD_PARTY, CI) get only your own section.
- The core's public interface is written first and kept stable. The Android thread starts once it is.
- Head threads: Sonnet 5.6, high effort. Subthreads: Sonnet 5.6, medium effort. Run one subthread at a time, unless the pieces touch completely separate files.
- Report what was not tested. Nothing counts as working on real audio hardware until a person has run it.

## Android USB output: take upstream's code, don't rework ours
Source: https://github.com/AnnChongS/BitPerfect-Android-DAC, `bitperfect-usb-bridge/` (MIT, Kotlin and C++; we were on 8f4eedd).
- Copy unchanged, at a pinned commit with a sync script (as for Hummingbird): the C++ engine, `jni_bridge.cpp`, `NativeUsbAudioBridge.kt` and its listeners, and the platform helpers that stand alone. This replaces our cut-down engine and `UsbDriver.java`.
- Do not copy `UsbDacManager.kt` whole: it is built around capturing other apps (MediaProjection, Shizuku, their UI). Write a small manager of our own that follows its open, claim, stream and volume sequence, and feed our player's samples to `prepareCaptureStream` / `pushCapturedPcmFrames`.
- Keep our volume rules: -20 dB for a new DAC, never above 0 dB, never restored or raised by us. So `nativeClose(restoreUnityVolume = false)`.
- Upstream is built for minSdk 34 and arm64 only. We are minSdk 26: check what the copied code needs below 34.
- Keep the Android 14 bit-perfect mixer route we have; upstream does not provide it.

## Settings fidelity (user feedback, 2026-12-24, after seeing the desktop patch)
"I want more fidelity of the web version settings, not the layout of what settings go where but the graph and the interactions. It kinda ruined it, they were super well designed on web."
- Where settings live may follow the host app. The graphs and their interactions must match the web version closely: what is drawn, what can be dragged, clicked, hovered and typed, live feedback, snapping, motion, readouts, undo.
- Reference: `web/eq/`, `web/settings/`, `web/player/BoostGraph.svelte`. Run the web version and use each control before porting it. Build custom components where the host toolkit's are not enough.
- Do a checklist per graph and control (web behaviour, ported or not), and compare screenshots side by side.
- Desktop only. The user does not want this rework on Android.

## Later: one fast update pipeline for the upstreams (user, 2026-12-24)
After the 14:08 UTC reset and once the major work is done, not before. Cover Hummingbird (`desktop/update.sh`), OpenJOC (pinned `rev` in `core/Cargo.toml`) and BitPerfect-Android-DAC (`android/tools/sync-usb-upstream.sh`): one command that reports which has a newer version, moves a chosen pin, applies, builds and tests, and names what broke. Short doc with the steps. Ideally a scheduled CI check that reports new versions.
