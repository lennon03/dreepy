# Merge the Chrome extension into the main player

Source of truth for the guide and its implementers. Work on branch `claude/extension-merge` (started from `claude/iso226-wip`, where the extension lives). Never push to main, never open a PR, never force-push.

## Goal

One player, one audio chain, two ways to run it:

- **Web:** the PWA, plus the Chrome extension (Dreepy on other browser tabs), plus the volume helper exe for the system volume.
- **App:** the shipped website plus the volume helper exe (today the desktop exe, which already reads the system volume).

The extension stops being a separate EQ and becomes the same Dreepy chain applied to a tab.

## Context the implementers need

- Read `ARCHITECTURE.md` (who owns what, the Backend interface, Safety), `roadmap.txt`, `gate.txt`, and `extension/README.md`.
- The app is moving to % and away from dB at the ear (the real output of the user's headphones or speakers can't be known; the Magic value finder will go). Nothing here should add new dB-at-the-ear logic. Always derive the EQ level from the shared level function (`computeLevel` in `shared/math.ts`), so the app and the extension change together when it moves to %.
- The loudness lab (`shared/loudness/`, Settings, Advanced, "Experimental: loudness lab") is parked: leave it as it is, off by default, and don't build on its ISO 226 parts. Reuse only the plain K-weighted meter (`kWeighting`, `SlidingGate`, silence hold), `TruePeak` and `Ballistics` where useful.
- Today `extension/dsp.ts` has its own adaptive ISO 226 EQ, phon guessing and sliders. That goes in phase 3.

## Phases (strictly one at a time)

### Phase 1: volume helper
- A `--volume-helper` mode of the exe (reuse `server/system-volume.ts`: Windows, macOS, Linux readers) that serves only the system volume over a localhost WebSocket on a fixed port, the same `windowsVolume` message as `/ws`.
- Only allowed origins connect: the PWA's domain (configurable list) and the extension's origin. Send the header Chrome needs for an https page to reach localhost (Private Network Access).
- Same safety rule as today: it only sets the volume on Windows, for the Gain feature (`PUT` equivalent), nothing else.
- `web/core/backend-web.ts` connects to it when it is running and gets the same system-volume messages as the desktop. Without the helper, the PWA behaves exactly as today. Add a feature flag so the UI can tell.
- Document the route and the mode in ARCHITECTURE.md.

### Phase 2: one audio chain for any source
- `web/core/engine.ts` also accepts a `MediaStream` (tab capture), not just its `<audio>` element. Everything after the source is shared: preamp, fixed filters, volume groups, convolution, clip cut, volume.
- Live sources can't be measured first, so their song-gain stage is replaced by an optional slow live correction: a gated K-weighted estimate of the current track (as ReplayGain measures a file), which also sets the EQ level; cuts follow fast and boosts slowly, limited to -15..+6 dB (shared/liveCorrection.ts), with a simple limiter after it. A toggle, **off by default** until heard (gate.txt: live gates only make sense for sound that can't be measured first).
- No change in behaviour for normal playback.

### Phase 3: the extension uses that chain
- The offscreen page runs the shared engine (phase 2) on the captured tab.
- Settings: the PWA pushes the user's settings (gear, profile, volume groups) to the extension when they change (Chrome's externally_connectable messaging from the PWA origin); the extension keeps a copy in `chrome.storage` for when the PWA is closed.
- The EQ level comes from the system volume (from the helper) through the same level function as the app.
- Popup: on/off per tab, the active profile, live readings (loudness, applied correction, limiter reduction), the live-correction toggle, and a button to open the PWA's settings. Remove the extension's own ISO 226 EQ, phon guessing and its sliders.
- Keep `extension/README.md` up to date (build, load unpacked, what needs the helper, known limits).

### Phase 4: shipping
- The helper as its own build target (or a documented exe flag), start with the system, Windows first.
- Extension icons, a zip for the Chrome Web Store later.
- ARCHITECTURE.md rows for the helper and the extension; roadmap.txt updated.

## Rules for every phase

- Keep it simple and easy to change later; reuse the shared code; follow the existing style; no unrelated refactors.
- Don't overtest: `bun run check`, `bun test` and the builds (`bun run build:extension`, plus the PWA build when touched) once at the end of each phase. The 2 known warnings in `web/eq/BoostChart.svelte` are fine.
- Nothing can be checked in a real browser or on Windows from the container: say exactly what is untested.
- Never play audio, never touch Equalizer APO files (ARCHITECTURE.md, Safety).
- Commit messages end with the attribution lines of the session. Push to `claude/extension-merge` only.

## Progress

- [x] Phase 1: volume helper (032a1b7)
- [x] Phase 2: one audio chain for any source (86568c1)
- [x] Phase 3: the extension uses that chain (1e10de3)
- [x] Phase 4: shipping (f49bb39)
