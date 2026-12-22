# Global mode: Dreepy's gain and EQ on all system sound

Source of truth for the guide and its implementers. The helper listens to all system sound, estimates its loudness, and writes gain and EQ into the user's EQ software: Equalizer APO on Windows, EasyEffects 8 on Linux. The audio never passes through Dreepy.

## Rules

- One implementer at a time. Simple, easy to change, existing style, no unrelated refactors.
- Never play audio. **While developing, never write in the real `C:\Program Files\EqualizerAPO\config`**: test against a temp folder through the env var `DREEPY_APO_CONFIG`. Never run a real install of the helper or write its registry keys: use `--portable` and another port (`SEV_HELPER_PORT`). Do not stop a program you did not start.
- At run time the product may write only `dreepy.txt`, one include line in `config.txt`, and a backup of `config.txt`, and only after the user enabled global mode.
- Light checking: `bun run check`, `bun test`, and the builds touched, once at the end. Say exactly what is untested.
- Stage only your own files (no `git add -A`), never push.

## Split of work

- TypeScript keeps the only copy of the level and EQ math (`computeLevel`). It samples it into a **table** that the helper only looks up and interpolates.
- The loudness tracker (`shared/liveCorrection.ts`) is used as is on Linux and ported to C# on Windows. A shared test vector file keeps them the same.

## Contract (`shared/global.ts`)

```ts
interface GlobalTable {
  v: 1;
  referenceLufs: number;
  filters: { type: "pk" | "lsq" | "hsq"; freq: number; q: number }[]; // at most 32
  minDb: number; stepDb: number;    // row i is for x = minDb + i * stepDb
  rows: number[][];                 // [gainDb, responsePeakDb, gain of filter 1, gain of filter 2, ...]
}
interface GlobalStatus {
  supported: boolean;               // EQ software found
  backend: "equalizerapo" | "easyeffects" | null;
  enabled: boolean;                 // the user's switch
  loudness: boolean;                // true: measure and even out (live correction). false: "already evened out", see below
  eq: boolean;                      // EQ and volume boost from the table (always true while loudness is false)
  active: boolean;                  // really applying: enabled, set up, and the output device is covered
  problem: string | null;           // one plain sentence for the user, null when fine
  lufs: number | null; correctionDb: number; gainDb: number; peakDb: number | null;
}
```

`x` = system volume dB + track loudness (LUFS) + live correction dB. Until a loudness is known, use `referenceLufs` for the last two together.

`gainDb` of a row is everything static the chain would apply (the Gain preamp, the volume cap cut) without the song gain and without the clip cut. `responsePeakDb` is the highest point of the filters' combined response, at least 0.

### Already evened out (`loudness: false`)

For music that is already loudness-levelled (ReplayGain, LUFS normalization). Nothing is captured or measured: no tap runs, correction is 0, the track loudness is taken as `referenceLufs`, so `x = system volume dB + referenceLufs`; the EQ follows the system volume only. `row.gainDb` (the Gain preamp) still applies. With no measured peak the headroom assumes 0 dBFS: `gain = min(row.gainDb, -row.responsePeakDb)`. `lufs` and `peakDb` are null, `eq` is reported true (an EQ-less evened-out mode would do nothing), and capture errors never show as a problem or make `active` false. Switching modes starts or stops capture at once, and the tracker starts fresh when measuring resumes. Writes follow the same rules (4 a second, 0.3 dB).

### Applied gain

`gain = min(correction + row.gainDb, -(peakDb) - row.responsePeakDb)`, where `peakDb` is the highest sample peak of the current track (dBFS) before our EQ. A new track starts from the previous track's peak; 0 dBFS when nothing is known. The peak used rises at once and falls by 1 dB a second at most (`easePeak`). `loudness` off: correction 0. `eq` off: row is [0, 0, ...]. No table yet: the same as `eq` off with reference -18 or the project's REFERENCE_LUFS.

Write at most 4 times a second, only when the gain or a filter moved by 0.3 dB or more since the last write, plus one last write once things settle. No music: hold.

### Helper routes (same Host and Origin checks as the existing ones)

- `GET /api/global` -> GlobalStatus
- `PUT /api/global` `{ enabled?, loudness?, eq? }` -> GlobalStatus. Enabling does the setup.
- `PUT /api/global/table` GlobalTable -> GlobalStatus. Body limit 64 KB for this route only. Validate everything: finite numbers, freq 20..20000, q 0.1..20, gains -30..30, sizes.
- WebSocket `/ws` also sends `{ type: "global", status }` on connect and on change, at most twice a second.

The table and the switches are kept on disk by the helper, so global mode works with the browser closed. Both loudness and eq default to on, enabled to off.

## Windows

- Capture: process loopback (`ActivateAudioInterfaceAsync`, `VAD\Process_Loopback`, EXCLUDE_TARGET_PROCESS_TREE with our own pid), 48 kHz float stereo. It should tap before Equalizer APO: **unproven**. Fallback when it cannot start: endpoint loopback on the default device, with our own applied gain subtracted from the reading. Capture only while enabled. Follow default device changes and recover from errors with a slow retry.
- `--capture-test`: prints loudness and peak of both taps every second. Read only.
- `--feedback-test`: for the user. Asks first, then while music plays alternates `dreepy.txt` between 0 and -12 dB a few times and says whether each tap hears it, then restores everything. Saves which tap to trust.
- Equalizer APO: config folder from `HKLM\SOFTWARE\EqualizerAPO` `ConfigPath` (64-bit view), or `DREEPY_APO_CONFIG`. On enable: back up `config.txt` to `config-before-dreepy.txt` (once, never overwritten), then put `Include: dreepy.txt` as its **first** line (a `Device:` line further down must not limit it), keeping the other bytes and the encoding. If another program (Peace) drops the line, put it back at most a few times, then report a problem instead of fighting.
- `dreepy.txt`: `Device: {endpoint guid}` first (only the output being followed; it ends with the file), then `Stage: post-mix` (microphones stay untouched), `Preamp:`, `Filter n:` lines as in `shared/peqtext.ts` (shelves as `LSC` / `HSC`: Equalizer APO skips `LSQ` / `HSQ`), then `Stage: post-mix capture` to restore the default. Invariant culture numbers.
- Flat (`Preamp: 0 dB`, no filters) on start, quit, disable, uninstall, session end and unhandled errors. Disable leaves the include line; uninstall removes it.
- Is Equalizer APO on the default output device? Read it from the registry; if not, `active` is false and `problem` says to turn it on in the Device Selector. `active` also needs a table (while the EQ is on) and a last write that worked.
- Tray menu: a checked item for global mode, with the applied gain in the status line.

## Linux (`Dreepy --volume-helper`)

- Socket: `$XDG_RUNTIME_DIR/EasyEffectsServer`, text lines. `get_property:output:equalizer:<id>:<prop>\n` answers a value or `error_...`; `set_property:output:equalizer:<id>:[left|right:]<prop>:<value>\n` answers nothing. Properties: `inputGain`, `outputGain` (dB, -36..36), and per channel `band<N>Gain|Frequency|Q|Type|Mode`.
- The user adds a second Equalizer effect in EasyEffects' output chain; Dreepy controls only that one (never `equalizer#0` when it is the only one, and never one that holds the user's own settings: `mayOverwrite`). When it is missing, `problem` says what to add. Reset it to flat on quit and disable.
- Capture: the monitor of `easyeffects_sink`, before the effects, with `parec`, or `pw-record` as fallback, as a child process. Only while enabled.

## Apps

- Settings gets the Whole computer rows (the Mode page in the web version, the "All system sound" page in the desktop app): on/off, the choice "Measure and even out" / "Already evened out", the EQ switch, live readings, the problem line, and setup help.
- The table is pushed whenever the settings change, as the extension's settings push does. The web version goes through the extension's bridge or straight to the helper, like the volume. The desktop server forwards to the helper on 4478.
- While `active`, the player and captured tabs turn off their own EQ, preamp, song gain and live correction, or everything would be applied twice. Player volume stays. In "Already evened out" the player also keeps its song gain, as the helper leaves the loudness alone.
- Convolution (`shared/convolution.ts`): the page sends the player's impulse response as float WAVs (`PUT /api/global/convolution`, one per sample rate) and then chooses it with `PUT /api/global { convolution: { id, name, channels, peakDb, on } }`; `null` removes it. `GET /api/global` has `convolution: { id, name, on, active, problem }`; without that field the helper is older. While the player renders an Atmos song for headphones it sends `convolutionHold: true` every 5 s, and the hold ends by itself after 15 s.
  - Equalizer APO: `dreepy-ir-<id>-<rate>.wav` next to `dreepy.txt`, one `If:` block per rate, as APO does not resample. Every write starts the response over, so with convolution a write needs a move of 1 dB and comes at most once a second.
  - EasyEffects: `irs/dreepy-<id>.irs`, loaded into the last Convolver that is empty or already holds a Dreepy file.

## Progress

- [x] 1. Windows helper
- [x] 2. Table, apps, no double correction
- [x] 3. Linux (EasyEffects 8.2.8+, Dreepy's own Equalizer instance; not yet tried against a real EasyEffects)
