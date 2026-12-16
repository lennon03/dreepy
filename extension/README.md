# Adaptive loudness: Chrome extension (experimental)

Adaptive ISO 226 equal-loudness EQ for the audio of the current tab, using the pure core in `shared/loudness/`.
Spec: `docs/specs/adaptive_iso_226_chrome_extension_handoff_spec.txt` (simplified, see Known limits).

## Build and load

```
bun run build:extension      # bundles into extension/dist
```

Chrome: `chrome://extensions` -> Developer mode -> Load unpacked -> choose `extension/dist`. Open a tab that plays
audio, click the extension's icon, switch **On**. Switch it off in the popup (or close the tab) to stop.

## How it works

- `background.ts` (service worker): on "start" gets the tab's one-time stream id (`tabCapture`), creates the offscreen document.
- `offscreen.ts`: `getUserMedia` on the stream id, one `AudioContext` per tab: stream -> worklet -> speakers (capture mutes the tab, so the processed audio is played back). Builds the fitted EQ table, forwards settings and telemetry.
- `worklet.ts` + `dsp.ts` (`LiveEq`): K-weighted 400 ms blocks every 100 ms -> `SlidingGate` (gates, Silence Hold) -> level to phon -> `Ballistics` (attack 500 ms, release 2.5 s). A bass/mid tilt reading (30-120 Hz vs 300 Hz-3 kHz, 2 s smoothing) scales the bass boost. The core's `isoEqFor` plans the EQ (low shelf, mud dip/peak, high shelf, boost clamps); applied gains glide (50 ms) and biquad coefficients are updated per render block with state kept, so there is no zipper noise. Then sub-sonic high pass (28 Hz) and a 3 ms lookahead peak limiter (ceiling -1 dB).
- `popup.ts`: power, live numbers (LUFS, phon, bass/mid ratio, EQ gains per band, limiter reduction), preset, strength, listening level offset, max bass boost, spectral tilt. Settings are saved in `chrome.storage.local` (overrides of `LIVE_DEFAULTS`).

Defaults live in `shared/loudness/config.ts`. Level mapping is the spec's digital-calibrated mode: phon = reference phon (80) + (LUFS - reference LUFS (-14)) + listening offset. Set the offset to how far down your headphones/speakers are.

## Known limits

- Not tested in a real Chrome yet; developed against the DSP in Node/Bun only (a sine through `LiveEq`).
- Chrome cannot read the OS volume, so the level is a guess from the offset slider.
- Only the 3-band topology is well exercised; the 6-band table works in the worklet but is not exposed in the popup. No FIR topology, sibilance-aware treble guard, bass ceiling compressor, dual-window metering, DOM volume sync or side panel.
- The limiter is a sample-peak limiter with a hard safety clip, not true-peak.
- The worklet allocates small objects ten times a second (EQ planning, coefficients per block); fine for a prototype, not the spec's zero-allocation target.
- Stereo only (mono is upmixed); no icons; no bypass crossfade. Changing the reference phon or topology rebuilds the EQ table (tens of ms) on the main thread.
- The popup shows numbers only while it is open. Output-device changes rely on Chrome following the default device; the context is only resumed on `devicechange`.
