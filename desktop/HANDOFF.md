# Desktop: handoff

Written 2026-12-24 when the desktop thread was wrapped up. Branch `claude/zealous-goodall-yu2615`.

## State

- `core/` has the audio math desktop and Android use, with tests ported from `shared/*.ts`.
- `desktop/` is pinned Hummingbird plus eight hook patches: processing in the playback chain, the settings page, the sidebar
  boost picture, Atmos playback, and sync with the phone with compressed Opus copies (`sync/`), and head tracking with the phone (turns Atmos headphone renders
  with OpenJOC's listener orientation). See `README.md`.
- Settings graphs and controls are ported from the web version. What still differs is in `FIDELITY.md`, mainly: no
  Loop 10 s, keys on the dots or Compare songs strip in Set by ear; no on/off switch for the room file; no other sidebar
  visualisers; no Loudness lab page.
- Windows: `.github/workflows/desktop-windows.yml` builds `Dreepy.exe` and runs the tests whenever what goes into the
  program changes. Download it from the run's page, under Artifacts. The program shares its data folder with an installed
  Hummingbird, and is not signed.
- Last checked at `0b26f6a`: the player and Dreepy tests and the core tests pass on Linux; Windows run 51659438817 (build,
  sync tests and tests) passed.

## Untested

- Audio on real hardware. An early Windows build was run on a real PC and reported to work; nothing more specific is known.
- Sync with a real phone or over real Wi-Fi: it was tested against the phone's server code on this machine, with the phone's
  library played by the test. So the Android app's reading of the `.opus` copies and its playlist code are untried with it.
  Large libraries too. In the running player only "computer is main" was driven.
- The Sync tab on Windows, and macOS altogether.
- The Set by comparing loop's timing (the silent test device runs much faster than real time).
- The collapsed sidebar, system file dialogs, a light theme, a real GPU on Linux, a head model download over the internet.
- `update.sh` since the seventh patch was added.

## Head tracking: what is untested

- A real phone and real Wi-Fi. It ran against a scripted phone in the tests (`src/tests.rs`) and against the app's own
  `HeadLink` and `HeadServer` on the computer (`android/tools/head-phone`; the ignored test `with_the_android_fake_phone`).
- Real audio hardware: the short queue (40 ms in the device's queue) may underrun there, above all in Windows shared mode.
  Nothing was listened to, so neither the direction of the turned sound by ear nor clicks. Direction is checked on the
  filters OpenJOC prepares, clicks only by the size of the steps in a quiet test stream.
- The delay at the ear. The figure shown is added up, with 20 ms assumed for the device's buffer.
- Whether the mounting choices match a phone really strapped on: the math is tested for all 24, the phone's axes are
  Android's documented ones.
- A turning head with the KU100 or KEMAR head or the user's own SOFA file (the tests turn the Dreepy head).

## Not started

1. **The update pipeline** for the three upstreams (end of `docs/next/NATIVE.md`): Hummingbird, OpenJOC,
   BitPerfect-Android-DAC. Only `update.sh` for Hummingbird exists.

## Choices in the sync that the spec did not make

- Compressed copies start off.
- Files with more than two channels are copied as they are.
- Answering a conflict with one side's file sends it uncompressed: the phone's server can replace a file, not delete one.
- A retagged or changed main file does not remake its copy while name and length stay the same; delete the copy to remake it.
