# Desktop: handoff

Written 2026-12-24 when the desktop thread was wrapped up. Branch `claude/zealous-goodall-yu2615`.

## State

- `core/` has the audio math desktop and Android use, with tests ported from `shared/*.ts`.
- `desktop/` is pinned Hummingbird plus seven hook patches: processing in the playback chain, the settings page, the sidebar
  boost picture, Atmos playback, and sync with the phone with compressed Opus copies (`sync/`). See `README.md`.
- Settings graphs and controls are ported from the web version. What still differs is in `FIDELITY.md`, mainly: no
  Loop 10 s, keys on the dots or Compare songs strip in Set by ear; no on/off switch for the room file; no other sidebar
  visualisers; no Loudness lab page.
- Windows: `.github/workflows/desktop-windows.yml` builds `Dreepy.exe` and runs the tests whenever what goes into the
  program changes. Download it from the run's page, under Artifacts. The program shares its data folder with an installed
  Hummingbird, and is not signed.
- Last checked at `3e844e2`: 684 player tests and the sync tests pass on Linux; Windows run 51619474783 (build 6) passed.

## Untested

- Audio on real hardware. An early Windows build was run on a real PC and reported to work; nothing more specific is known.
- Sync with a real phone or over real Wi-Fi: it was tested against the phone's server code on this machine, with the phone's
  library played by the test. So the Android app's reading of the `.opus` copies and its playlist code are untried with it.
  Large libraries too. In the running player only "computer is main" was driven.
- The Sync tab on Windows, and macOS altogether.
- The Set by comparing loop's timing (the silent test device runs much faster than real time).
- The collapsed sidebar, system file dialogs, a light theme, a real GPU on Linux, a head model download over the internet.
- `update.sh` since the seventh patch was added.

## Not started

1. **Head tracking with the phone** (`docs/next/SYNC_AND_HEAD.md`). The wire protocol is written there and the Android
   thread reports its side pushed, not yet run on a phone. Nothing exists on the desktop or in `core/`. From the Android
   thread: a HELLO from the connected computer's address on a new port keeps the session.
2. **The update pipeline** for the three upstreams (end of `docs/next/NATIVE.md`): Hummingbird, OpenJOC,
   BitPerfect-Android-DAC. Only `update.sh` for Hummingbird exists.

## Choices in the sync that the spec did not make

- Compressed copies start off.
- Files with more than two channels are copied as they are.
- Answering a conflict with one side's file sends it uncompressed: the phone's server can replace a file, not delete one.
- A retagged or changed main file does not remake its copy while name and length stay the same; delete the copy to remake it.
