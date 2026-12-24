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
- Keep Atmos playback (OpenJOC, see `vendor/openjoc` and THIRD_PARTY.md).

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
