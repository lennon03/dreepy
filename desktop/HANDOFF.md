# Desktop: handoff

Written 2026-12-24, during the settings fidelity work. Branch `claude/zealous-goodall-yu2615`.

## State

- `core/` is complete for what desktop and Android use, with tests ported from `shared/*.ts`.
- `desktop/` is pinned Hummingbird plus seven hook patches, processing in the playback chain, the settings page, Atmos
  playback and sync with the phone, with compressed Opus copies (`sync/`). See `README.md`.
- The settings page works, but its graphs and controls do not yet match the web version ("Settings fidelity" in
  `docs/next/NATIVE.md`). That is the work in progress, one graph at a time, starting with the equalizer.
  `FIDELITY.md` (added with the first graph) is the checklist, `screenshots/` has the pictures.

## Untested

- Real audio hardware: nothing has been heard. All runs used the test harness's dummy device or a dummy ALSA device.
- Windows and macOS builds. Linux only, with screenshots under Xvfb and software Vulkan.
- CI: only the Windows build and tests (`.github/workflows/desktop-windows.yml`).
- Sync has not met a real phone.
- The loudness lab is not wired into desktop playback.

## Next

1. Settings fidelity: finish the checklist.
2. The update pipeline for the three upstreams (end of `docs/next/NATIVE.md`): Hummingbird, OpenJOC, BitPerfect-Android-DAC.
