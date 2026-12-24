# Desktop: handoff

Written 2026-12-24, during the settings fidelity work. Branch `claude/zealous-goodall-yu2615`.

## State

- `core/` is complete for what desktop and Android use, with tests ported from `shared/*.ts`.
- `desktop/` is pinned Hummingbird plus six hook patches, processing in the playback chain, the settings page and Atmos
  playback. See `README.md`.
- The settings page works, but its graphs and controls do not yet match the web version ("Settings fidelity" in
  `docs/next/NATIVE.md`). That is the work in progress, one graph at a time, starting with the equalizer.
  `FIDELITY.md` (added with the first graph) is the checklist, `screenshots/` has the pictures.

## Untested

- Real audio hardware: nothing has been heard. All runs used the test harness's dummy device or a dummy ALSA device.
- Windows and macOS builds. Linux only, with screenshots under Xvfb and software Vulkan.
- CI: none for `core/` or `desktop/`.
- The loudness lab is not wired into desktop playback.

## Next

1. Settings fidelity: finish the checklist.
2. The update pipeline for the three upstreams (end of `docs/next/NATIVE.md`): Hummingbird, OpenJOC, BitPerfect-Android-DAC.
