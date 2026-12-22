# Spatial audio visualiser: plan

Builds on `VISUALISER.md` (the facts). three.js, 2.5D. Built; where the build differs from the first plan, the text below is updated. Numbers marked (m) were measured with throwaway code on a 4-core 2.1 GHz Xeon, Chromium 159 headless; (e) are estimates.

## What comes from the image

The user compared the reference image with the sketch and preferred the sketch, so the sketch is the design. Taken from the image: a deeper and taller room than the sketch had (more height between floor and ceiling), a trail behind a moving object, and light pools a little stronger. Not taken: the corner view, walls and slab, speaker cabinets, segmented meters, orbs, the seated figure, the channel list, the radar, and everything the data cannot support (labels and bands on objects, Gain and Size, an active count).

## 1. What is shown

One room seen from behind and above the listener, front at the top, left on the left. In order of weight:

1. **The 12 speakers.** Each is a group of five upright bars: sub, bass, low-mid, presence, air (60 / 250 / 2k / 6k Hz, the bands of `atmos-report.ts`). LFE is one bar, since only its sub band means anything. Bar length = level.
2. **A soft pool of light** under each speaker, sized by its total level, tinted by its band mix. This is what is seen from across the room; the bars are for looking closer.
3. **Objects.** Small light diamonds at their placement, as big as their own sound is loud (measured by our patch to the decoder, see the brief, section 3), on a scale from the song's loudest object. The ring on the floor is as wide as the size the file gives the object; it was 0 in every song measured.
4. **Room.** Wireframe, faint floor grid, a small head. Channel names in small dim text.

Tried and dropped: concentric rings per speaker (levels cannot be compared), a rainbow palette (looks like a stock equalizer), an orthographic camera (comparable, but the room reads as a flat rectangle).

| Question | Decision |
|---|---|
| Height | Ceiling speakers hang at the ceiling plane with a thin line to the floor. Objects have a line and a ring on the floor, so the gap is the height. z 0 = floor plane, 1 = ceiling; negative z is drawn below the floor. |
| Level | One dB scale for all speakers, 50 dB from the loudest speaker level found in the song so far (it only rises, and eases). -20 dB is then 60% of full length and -35 dB is 30%, so surrounds and heights stay visible **without** the separate height gain the brief suggests, which would make lengths incomparable. |
| Bands | Position in the group says which band. Colour repeats it: warm (low) through neutral to cool (high), low saturation. Never colour alone. |
| Motion | An object that moves brightens and draws the last 1.5 s of its path, then settles. Glides follow the file's ramps exactly; a jump is a jump, with no invented path. |
| Objects at one spot | Side by side. Real songs put several slots on the same grid point. |
| Silent C / LFE / any | Below the scale for 3 s: bars and name fade to 25%, and return at once with signal. The place stays, so the layout never shifts. |
| Stereo song while open | The view stays. Only L and R are lit, from two real analysers on the song's source; no objects. |
| Paused | Holds the exact frame of the paused position. Rendering stops once it has settled. |
| Seeking | Holds the last frame, dimmed after 250 ms, until data for the new position is there, then eases to it. |
| Reduced motion | No path trails, levels averaged over 1 s. |
| Hidden tab | No drawing (rAF) and no decoding. |
| Narrow window | The whole picture scales to fit, and names get a little smaller. Readable down to about 360 px for the view itself. |

Camera: 22 degree perspective, 36 degrees up. The distance is fixed and a window only scales the picture. Speaker groups face the camera and have one size at any distance, so bar lengths compare across the room. Speaker places are slightly schematic (ceiling pairs moved inwards) so no two groups overlap (a unit test).

No camera drift at first: it adds motion that means nothing.

## 2. Where it lives

- A view in the main panel: `{ kind: "spatial" }` in `nav.svelte.ts`, titled "Spatial audio". It gets Back, history and restore after reload for free; the player bar, sidebar and queue stay.
- Opens from the **Spatial** badge in the player bar, which becomes a button. It exists only for spatial songs, so there is never a button with nothing behind it. The same badge closes it; so do Back and Escape.
- One control in the view header: full screen (the room and nothing else; Escape leaves).
- No settings page, no look picker. The sidebar radar of the brief is a later step.

## 3. Data path

A **dedicated worker** (`/spatial-levels.js`) decodes the song a second time, in 7.1.4 with object positions on. The service worker is not touched, so playback code carries no new risk.

    page: file + clock  ->  worker: decode, FFT  ->  page: frames by sample number  ->  scene reads at the clock

- **File:** a new `backend.songFile(id)` returns the `File` (`fileOf(id, false)`, never asks for permission). After a reload without access the room is empty until play.
- **Frame:** every 768 samples (16 ms), 2048-point FFT, 12 channels x (level + 5 bands) as one byte of dB each: 4.5 KB per second, 1 to 1.8 MB per song (e). Kept for the last 3 songs, so seeking back or replaying costs nothing.
- **Objects:** the decoder's event records, kept as they are. The page works out a position at any time from the event and its ramp.
- **Clock:** `el.currentTime` minus the AudioContext's output latency. Both decoders' delays are removed through the PCM's own timestamps (speaker mode: 609 samples (m)), so event samples and level samples share the song's timeline.
- **Pace:** decodes 20 s ahead of the clock, then sleeps.
- **Seek:** if the target is not decoded yet, restart 3 access units before it. Positions come with every access unit in the fixture, so a mid-song start has them at once (m); if a real song sends them rarely, objects appear at their first record.
- **Head or render switch:** nothing to redo, speaker levels do not depend on it. The view holds while the element reloads.
- **Song change:** a new job number; late messages of the old one are dropped. One worker lives as long as the view.

### Cost

| | Of one core |
|---|---|
| 7.1.4 decode in a browser worker (m, fixture) | 9.8% |
| with levels and bands (m) | 11.8% (8.5x realtime; Bun: 8.7x) |
| binaural playback decode (m, fixture) | 18.8% |
| both at once (m) | 12.4% + 18.9%: they do not slow each other |
| 7.1.4 for a real song (e, from the brief's 3.4 to 3.7x in Bun, as browser and Bun measured equal) | 27 to 30%, plus about 3% for bands |

The fixture has **one** object, real songs have 15 or 16, so the fixture numbers are too kind; use the last row.

Worker memory 3.5 MB (m). First second of data 95 ms after the worker starts (m, fixture).

### Playback must not stutter

- Different thread, and Chromium buffers the spatial stream 14 to 16 s ahead (m).
- One core for the whole browser, binaural playback and **three** level decoders (about one real song's load): no stall beyond the start and seek ones that occur without them (m). But the buffer fell from 8.1 s to 1.6 s, and a real song's binaural decode is about twice as heavy as the fixture's (e, 42% of a core).
- So the page holds the worker while the element has little buffered: with a 4 s limit the buffer stayed at 4 s and over in the same test (m), and each level decoder still ran at about 1.4x realtime. The build uses 4 s, and 1 s for the 3 s after a start or a seek. If data falls behind, the picture holds; audio always wins.

Not chosen: decoding in the service worker (shares the playback thread), extending OpenJOC to report levels (a fork to maintain), analysing the whole song before showing it (a minute of waiting).

## 4. Scene

- `web/player/spatial/`: `SpatialView.svelte` (shell, frame loop), `feed.ts` (worker, clock, guard), `timeline.ts`, `display.ts`, `layout.ts` (pure), `scene.ts` (all three.js, loaded with `import()`). `web/core/web/spatial-levels.ts` (worker), `shared/spatial/level-job.ts` and `levels.ts` (pure).
- Draw calls: bars (1 instanced mesh, 56), pools (1), object diamonds (1), floor rings (1), object lines (1), trails (1), room lines (1), names (1 atlas), head (2): 10. The sketch, not instanced, used 33 and took 6 ms per frame at 900 x 560 in **software** WebGL (m).
- Per frame: write into fixed typed arrays, no allocation, no Svelte state. Device pixel ratio capped at 2. 60 pictures a second in software WebGL at 1280 x 800 (m).
- **No bloom.** The pools are a radial shader on a quad. Bloom adds full-screen passes and blurs the bar ends, which carry the data.
- Attack about 30 ms, release about 250 ms.
- WebGL missing or context lost: one plain line in the view; a restored context rebuilds the scene.

### Size

- three 0.188.0, only what is used, in its own chunk with the scene: 562 KB, **140 KB gzip** (m). With the bloom classes: 5 KB gzip more (m).
- `build-pwa.ts` already splits on `import()`, **but puts every chunk in the service worker's precache**, so three would download at install for everyone. That chunk is left out; `sw.js` keeps it in the versioned cache the first time it is used. Without a connection the first opening then fails with a plain line.
- `three` as a dependency, `@types/three` as a dev one; the MIT notice in `THIRD_PARTY.md`.

## 5. Tests

WebGL works in the installed headless Chromium with no extra flags (SwiftShader) (m); screenshots of the scene come out right.

- **Unit (`bun test`):** bands and levels on tones and noise with known power; frame lookup across seeks and gaps; ramps, jumps, inactive slots; projected speaker groups do not overlap.
- **Fixture through the real worker code:** 128 access units, 640 events, sample alignment, a mid-song start equals a continuous decode.
- **Browser (built on `e2e-spatial.ts`):** badge opens and closes; three's chunk is requested only then; pause, seek, head switch, song change, stereo song; no extra `waiting` events; no drawing while hidden or settled.
- **Look:** the fixture cannot show it. It has one object that jumps five times per access unit, and every speaker but LFE is near -90 dB (m). For screenshots the script answers the worker's URL with one that sends made-up frames shaped like the three songs in the brief; nothing for this ships in the app.

## 6. Risks, and what goes first

| Risk | Answer |
|---|---|
| A real song costs more in a browser than estimated | The buffer guard; then 32 ms frames; then a smaller lead |
| Weak laptops: a third of a core more battery use while the view is open | Works only while visible and playing |
| Bluetooth delay reported wrongly | Visible offset; no fix from the page beyond the browser's figure |
| Fifteen objects on speaker spots look crowded | Objects are drawn inside the room, speakers at its walls |
| The LFE filter remembers longer than the 3 access units decoded before a seek | Up to 2.4 dB off, only far below its level (m); not visible |
| The scale rises after a loud part arrives | Eased; 20 s of lead hides most of it |

Nothing had to be cut except merging the bars in very small windows, which was not needed.

## Not verified

No real song was available: the CPU load with 15 or 16 objects, sync by ear, and the look with real levels still need one.
