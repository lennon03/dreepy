# Spatial audio visualiser: brief

A brief for designing the visualiser of spatial audio (E-AC-3 JOC, "Atmos music") songs. It says what data exists, what the app can provide, what real songs contain, and the design direction that follows. Nothing here is built yet.

## 1. Where it fits

- Dreepy is the PWA + the Chrome extension + the helper (the desktop app is gone). Svelte 5 with runes, TypeScript, Bun.
- three.js, as a 2.5D view (the user's choice), loaded only when the visualiser opens. No other new dependencies.
- The look is dark, calm and rounded; theme variables are in `web/theme.css`, motion in `web/motion.ts`. The sidebar already has a small visualiser fed by an AnalyserNode after the EQ.
- Spatial songs already play: the service worker decodes them with OpenJOC (WASM) and streams a WAV to the `<audio>` element. Code: `shared/openjoc.ts` (decoder wrapper), `shared/spatial/` (streaming), `web/pwa/spatial-sw.ts` (service worker).
- In the UI the feature is "Spatial audio (E-AC-3 JOC)". Don't use "Dolby Atmos" as a feature name (trademark); describing the files as Atmos music in docs is fine.

## 2. What is inside an Atmos music file

Every file measured so far: an `.m4a` with one E-AC-3 track, 48 kHz, 768 kb/s, labelled "Dolby Digital Plus + Dolby Atmos" by ffprobe.

- **A 5.1 core** (L, R, C, LFE, Ls, Rs). Players without Atmos play only this.
- **JOC data** (Joint Object Coding): how to pull objects back out of the core. All files so far use 16 object slots (complexity index 16).
- **Object metadata (OAMD)**: per slot a position in a room box, gain, size, ramp time and active state, updated over time.

The 16 slots are not the studio's original tracks: the encoder merges up to 128 authored objects into them. A slot is "a group of sounds placed together", not "the vocal". Don't label slots as instruments.

Timing: one access unit = 1536 samples = 32 ms at 48 kHz. Position changes come with a ramp (glide), not jumps.

## 3. The data

### OpenJOC CLI export (richest; use it for mockups)

```sh
ffmpeg -i song.m4a -map 0:a -c copy -f eac3 song.ec3      # the CLI reads raw E-AC-3
cargo build -p openjoc-cli --release --locked              # in a checkout of github.com/chyinan/OpenJOC
openjoc export-positions song.ec3 -o positions.jsonl       # or --format csv
```

One JSON object per line, sorted by `(sample, source_order)`:

```json
{"schema_version":1,"au_index":0,"source_order":0,"sample":0,"sample_rate_hz":48000,"ramp_duration_samples":0,"object_index":0,"topology_epoch":0,"object_kind":"dynamic","anchor_label":null,"active":true,"coordinate_space":"oamd_room","x":0.2419,"y":0.0645,"z":-1.0,"gain_state":"db","gain_db":0,"width":0.0,"depth":0.0,"height":0.0,"screen_anchor":false,"screen_factor":null,"depth_factor":null,"distance_kind":"inside_room","distance_factor":null}
```

- `sample / sample_rate_hz`: time in seconds. `ramp_duration_samples`: how long the glide to `x, y, z` takes. The export does not interpolate; the viewer ramps.
- `object_index`: the slot. `topology_epoch`: slots are reassigned when it changes; don't interpolate across epochs.
- `object_kind` / `anchor_label`: dynamic objects vs anchored channels (in the songs measured, slot 0 can be an anchored LFE with no position).
- `gain_db`: metadata gain, not the signal level. `width/depth/height`: object size.

### In the app (for a live visualiser)

The WASM decoder can output positions: `openjoc_wasm_decoder_enable_object_positions`, `_object_positions_ptr / _len`, `_clear_object_positions`. Each record is 7 f64 values: `[object_index, start_sample, ramp_samples, x, y, z, active]`. No gain, size or kind there.

`vendor/openjoc/object-levels.patch` adds each object's own level: `_object_levels_ptr / _len`, 4 f64 values per object and 768 samples: `[object_index, start_sample, mean_square, extent]`. The decoder rebuilds every object's sound before it renders the speakers, so the level is measured on that sound, with the metadata gain and the stream's dialnorm applied. It comes before the renderer's output limiter, so compare objects with each other, not with the speakers. `extent` is the largest side of the metadata size.

### What does not exist

- **What an object is.** Nothing names it, and a slot is a group of merged sounds. Its loudness is not written in the file either, but it can be measured (above); so can the kind of sound it carries (section 8).
- **Per-speaker signals** exist only if we render to a speaker layout. OpenJOC's 7.1.4 channel order (`openjoc-scene`, `SPEAKER_LAYOUT_7_1_4_CHANNELS`) is `FL FR FC LFE Lb Rb Ls Rs TFL TFR TBL TBR`: Lb/Rb are the back surrounds, Ls/Rs the side surrounds, T* the four ceiling speakers. Rendering to speakers in the app means a second decode (speaker mode runs at about 3.7× realtime in Bun, binaural about 2.4×).

## 4. What real songs contain

Measured with `scripts/atmos-report.ts` (section 7) on three commercial releases: Nanawoakari "Pit" (216 s), Yorushika "Bubble" (235 s) and Pink Floyd "Money" (2023 remaster, 390 s). Levels are OpenJOC's 7.1.4 render; shares are of each song's total energy.

| | Pit | Bubble | Money |
|---|---|---|---|
| Objects moving | 3 of 15, rarely (0.26 per second on average) | almost none (0.06) | none at all |
| Objects placed high (z > 0) | 25% | 32% | 27% |
| Front L + R + C | 93% (C used: 34%) | 98% (no C, no LFE) | 69% (C 0.7%) |
| Back surrounds Lb + Rb | 1.5% | 0.3% | 26%, in the top 3 loudest most of the song |
| Side surrounds Ls + Rs | 1.2% | 1.4% | 2% |
| Heights (4 ceiling) | 0.5%, front heights partly copy the fronts (r 0.66–0.78), back heights nearly silent | 0.4%, separate content; front heights mostly air (centroid about 6 kHz) | 2.1%, separate content |
| LFE | 3.7% (but only 16% of the sub; the fronts carry the rest) | 0 | 0.1% |
| Spectral centroid range (non-LFE) | 573–3586 Hz | 377–6372 Hz | 397–1463 Hz |

Findings:

1. **Objects don't move in music.** Across three songs, motion is rare or absent; Money never moves a single object. Objects sit at fixed points (on a 0 / 0.5 / 1 grid, effectively speaker positions): the mix uses them as fixed placements. There are no jumps (no ramp-0 moves of 0.25 or more).
2. **Gain is 0 dB and size is 0 throughout** in the songs measured: nothing to show there.
3. **Height (z) runs 0..1** in all three songs, with values such as 0, 0.38, 0.63, 1. The reading "0 = ear level, 1 = ceiling" is inferred from the data, not documented. The synthetic OpenJOC fixture goes down to −1.
4. **The speakers are where songs differ:** front-heavy with centre (Pit), essentially stereo with a faint air layer up top (Bubble), a strong second layer in the back surrounds (Money).
5. **Frequency differs by speaker:** fronts carry the bass, side surrounds can be air-heavy (Pit: 26–29% above 6 kHz), heights can be pure air (Bubble). "Sparkle vs bass" can be shown per speaker, not per object.
6. **Secondary speakers are 15–25 dB below the fronts** (Pit fronts about −35.5 dBFS RMS, surrounds about −52, heights about −56 to −75). A linear display shows them as empty.
7. **Centre and LFE can be unused** (Bubble has neither).

## 5. Design direction

Recommended: 2.5D for the big view, 2D radar for small spaces, with **speakers as the main layer and objects as a quiet placement layer**.

- **2D top-down:** clear and cheap, fits the sidebar; height is lost or only hinted.
- **Full 3D with an orbiting camera:** needs a 3D library (not allowed) or raw WebGL; floating dots are hard to place; people spin the camera instead of watching.
- **2.5D, fixed raised camera, Canvas 2D (recommended):** reads instantly. Every object casts a shadow on the floor; the gap between object and shadow shows height.

The room view:

- A dark wireframe room, faint floor grid, a small listener head in the middle facing forward.
- **The 7.1.4 speakers are the main thing:** each glows by its level and is coloured by its dominant band (sub, bass, low-mid, presence, air). Use a dB scale normalised per song, and give the heights their own display gain, so the layer that makes it spatial stays visible.
- **Objects:** small calm markers at their placements, with floor shadows. When an object moves, highlight it (trail, brighter) since it's rare. A marker is as big as its own measured level; its ring on the floor grows with the metadata size, for songs that use it.
- Channels with no signal (no centre, no LFE) fade out rather than showing dead meters.
- Smooth by default: follow the ramps, ease, no jitter.

The radar (sidebar, mini player): top-down circle, head in the middle, speakers as segments of the ring glowing by level and band; height speakers as an inner ring.

### Notes on the first mockup

- Keep: the per-speaker band meters (the data supports them), the room with floor shadows, the radar.
- Drop: band labels on objects (`#01 (Low)`, `#09 (High)`), the Gain and Size sliders (constant in real songs), and "12 / 16 Active" (it would read 15 / 16 for the whole song).
- Fix: the speaker set. It showed Lb twice and Ls/Rs twice; 7.1.4 is FL, FR, FC, LFE, Lb, Rb, Ls, Rs + TFL, TFR, TBL, TBR.

## 6. A live visualiser in the app (later)

- The service worker already decodes each spatial song while it streams. It can turn on positions and post the records to the page with their sample numbers (a few KB per second).
- It decodes ahead of playback and restarts on every seek, so the page buffers records and plays them against `<audio>.currentTime` (sample = currentTime × 48000), dropping the buffer on seek.
- Speaker levels need a 7.1.4 render: either a second decoder in speaker mode (extra CPU) or a per-object/per-speaker level output added to OpenJOC's WASM bridge (a fork to maintain).
- Decoder latency is about 577–609 samples (about 12 ms): negligible for visuals.
- Keep it smooth while the worker decodes: one canvas, `requestAnimationFrame`, no allocations per frame, no drawing while hidden.

## 7. Measuring more songs

```sh
bun scripts/atmos-report.ts song1.m4a song2.m4a --out reports --openjoc-cli /path/to/openjoc
```

- One 7.1.4 decode pass per file with positions on (about 3.4× realtime here); `--openjoc-cli` adds the CLI export (gain, size, kind, epochs).
- Writes `<name>.md`, `<name>.json` and `summary.md`: object activity and motion, height use, per-speaker level, energy share, band energies, spectral centroid, height vs ear-level similarity.
- `--seconds N` for a quick run, `--ear-z N` to change the assumed ear level.
- Never commit songs: run it on local files.

## 8. What kind of sound an object carries

`shared/spatial/kinds.ts`. The decoder hands out each object's own samples (`_object_pcm_ptr / _len`: 16 slots of 1536 f32 per access unit). In the levels worker, `Ear` keeps seven bytes per object and access unit: five band levels, how tonal the middle is, and in how many octaves the tones slide. In the page, `Judge` weighs five seconds around each half second and takes the latest clear judgement. After a seek the worker also reads the 8.6 s before it, in one go, once 6 s ahead are known.

- **Vocals against instrument** is the hard part: voices slide in pitch all the time, held notes do not. Bent notes (a guitar solo) can pass for a voice. Drums have no kind of their own: they are a mix.
- **How it shows:** a logo under the object (`KIND_SIGNS` in `web/player/spatial/colors.ts`), none for a mix. The diamonds have one colour.
- **First author's figures, not checked again** (three private songs): vocals named in 88 to 99% of the sung parts, and wrongly in 14 to 27% of the rest.
- **Own check** with free sounds (fluid-soundfont-gm, espeak-ng, flite), 16 s each, alone: 29 of 30 pitched instruments above the bass are "instrument" (a glockenspiel is "shimmer"); 9 of 11 basses "bass" (a picked and a slapped one are "instrument"); 9 of 9 cymbals and shakers "shimmer"; 6 of 6 drums "mix"; 8 of 8 spoken voices "vocals". The rules for bass and cymbals were widened after a first round; half of the sounds were tried only then. Sampled choir "aahs" are "instrument": they hold their pitch. A small band is "instrument" and not "mix"; with a voice as loud over it, "vocals" half of the time. The voices are synthetic speech, not singing.
- **Cost** per access unit (32 ms of sound): `Ear` 1.5 to 2.3 ms with all 16 slots sounding, next to a decode of 3.5 ms for the small fixture and about 8.6 ms for real songs (section 3). `Judge`: about 1 ms in a frame that brings new data, else 0.01 ms.
