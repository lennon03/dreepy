# Handover: the UI rework and Atmos session (2026-12-21 and 22)

What branch `claude/compassionate-franklin-doufnl` did, what was read and judged sound, and what is left. Everything here is on `main`; what came later is in section 5. `ARCHITECTURE.md` says how the parts fit together; this file says what state they are in.

## 1. What the user wants

- Dreepy improves listening: boosts that follow the volume, EQ, spatial audio, convolution; in the player, in Chrome or on the whole computer. The product must say so itself.
- It must not look AI-made: few words, neutral colours, nothing busy, minimal and modern. No explanations on screen that a label can replace.
- Left alone: the look of the music player and the guide. Set by ear keeps its one-screen layout. The menu keeps its six boxes.
- Don't overtest. Dig into logic that looks badly made, not into every case.
- The Studio look of the visualiser stays as it is and stays the default.
- Dialnorm stays "calibrated"; the unity / compatibility setting is not wanted.
- Pushing to `main` needs the user's word each time. No pull requests unless asked.

## 2. What was done

| Area | Result |
|---|---|
| Menu, setup | `/start` asks where the effects should work and shows only the installs that needs. UI A/B picker removed. |
| Places | One choice (player, browser, whole computer) in place of four modes. System volume is used whenever the helper offers it. |
| Sound settings | A Sound page with the main switches, a page per effect, expert controls behind Edit or in Advanced. |
| Gain | 100% is always the loudest marker; default boost works for new users; whole-computer boost no longer follows the player's volume; lab gain is no longer late. |
| Lyrics, Last.fm | Panel with clickable lines; `.lrc`, tags, lrclib.net on request. Scrobbling through `api/lastfm.ts`. |
| Atmos | Head switching without a reload, 9.1.6, own SOFA heads, faster measuring that says why it fails. |
| Visualiser | Studio and Living room looks, objects sized by their loudness, trails only for sounds that glide. Living room: speakers and walls can be switched off. |
| Isolation | Tab beside the queue; any mix of speakers and objects. |
| Whole computer | Convolution through Equalizer APO and EasyEffects; Advanced shows exactly what they were given. |
| Tools | `scripts/gain-report.ts` compares the lab's gain with the normal one over a library; `scripts/atmos-report.ts` reads what songs hold. |

## 3. Read and judged sound

"Sound" means: read through, faults found were fixed, and the structure is worth keeping. The last column is the evidence; it is not a promise about real devices.

| Part | Files | Evidence |
|---|---|---|
| Level and boost math | `shared/math.ts`, `boostcurves.ts`, `gain.ts`, `magic.ts` | Unit tests. Pure, one copy. |
| Loudness lab | `shared/loudness/` | Unit tests; switches and timing fixed. Tried on generated sound only. |
| Spatial stream | `shared/spatial/{units,stream}.ts`, `web/pwa/spatial-sw.ts` | Unit tests, `e2e-spatial.ts`. Seeks are bit-identical to a continuous decode. |
| OpenJOC wrapper and patch | `shared/openjoc.ts`, `vendor/openjoc/` | Unit tests; sound unchanged by the patch. Mixed isolation: a limited object is exactly its part of the chosen speakers. |
| Measuring Atmos songs | `web/core/web/spatial-measure.ts` | Unit tests; three real songs measured here. |
| Visualiser | `web/player/spatial/` | `e2e-spatial-view.ts`: one worker, one WebGL context, nothing drawn while paused. |
| Extension | `extension/` | Ran in Chromium on a tab with test tones. |
| Linux helper | `server/` | Ran against a stand-in for EasyEffects and the system sound. |
| Windows helper | `helper/*.cs` | Compiles with Mono; self-test of 804 checks. Never run on Windows. |
| Equalizer APO files | `helper/EqualizerApo.cs` | File edits tested in a temp folder; writes only `dreepy*` files and one Include line. |
| Setup, menu, places, sound pages | `web/start/`, `web/hub/`, `web/eq/`, `shared/mode.ts` | `screenshots.ts --check`; looked at in desktop, tablet and phone widths. |
| Importing and saving | `shared/{settings,peqtext,profiles,curves}.ts`, `web/eq/export.ts`, `web/core/brir.svelte.ts` | Unit tests; import, two windows, damaged settings and an aborted write tried in Chromium. |
| Lyrics, Last.fm | `shared/{lyrics,scrobble}.ts`, `api/lastfm.ts` | Unit tests, a stand-in for Last.fm. |

## 4. Not cleared

**Never properly reviewed**
- Player extras: search, playlists, cover art, sidebar visualisers, installing as an app.
- System volume on macOS.

**Never tried for real**
- Windows with Equalizer APO, real EasyEffects, real system volume.
- The extension on YouTube or Spotify.
- Phones, Firefox, Safari.
- Last.fm sign-in (needs `LASTFM_API_KEY` and `LASTFM_API_SECRET` in Vercel).
- How the default boost, Set by ear and the lab sound.

**Known limits**
- On headphones a floor object alone is about 6 dB quieter than in the full mix. That is OpenJOC's own mixing.
- A mix of speakers and objects needs two decoders, so it costs up to twice the work. It ran faster than real time here (2 s of sound in about 1.5 s), which leaves little room on a slow computer.
- Many songs carry everything as objects, so "Only speakers" and "Only objects" split by position.
- A typed "Full at" level of an EQ profile is absolute, and all gear profiles share it: after the system volume goes away and the gear is switched it can be wrong for one of them. A design matter, not changed.
- The user once saw three songs fail to measure at once. The cause was not found; the message now carries the real error.

## 5. What is left

1. **Colours by kind of sound**: done, on `main` (`shared/spatial/kinds.ts`, `docs/next/VISUALISER.md` section 8). Tried on free instrument samples and synthetic speech only:
   how well it names real singing is open until it is tried on real songs. Known weak spots: held choir notes, and a voice inside a full mix.
   The kinds show as small logos under the objects (`KIND_SIGNS` in `web/player/spatial/colors.ts`), not as colours. An object that is silent for 2 s is hidden: the limit is `SILENT` in `timeline.ts`,
   tried on made-up levels only.
2. The reviews under "Never properly reviewed", in that order. **Paused by the user on 2026-12-22, before anything was changed: start again only when they say so.** For the player: two open windows both write `dreepy.playback` every 2 s, so an idle one can overwrite the other's queue and position.
3. The user: a new `v*` release (the helper's convolution and Advanced view need it), the updated extension, the Last.fm keys, a try on Windows.

## 6. Checks

```
bun run check
bun test
bun run build:pwa                 # before the browser checks
bun scripts/e2e-spatial-view.ts   # alone: its timing checks fail on a busy machine
BROWSER=/opt/pw-browsers/chromium bun scripts/e2e-spatial.ts
bun scripts/screenshots.ts --check   # CHECK='^\((a|b|c)\)' runs a part; the parts can run side by side
```

The wasm: `bun scripts/build-openjoc-wasm.ts <OpenJOC checkout>` (needs Rust and `wasm-opt`), with the checkout at the commit in `vendor/openjoc/BUILD.json` and the patch applied.
Songs are private and copyrighted: never commit them. Committed pictures use the made-up song.
