# Architecture contract

**THE DESKTOP APP (THE `server/` WINDOW APP AND ITS `.exe`/AppImage) IS LEGACY AND DISCONTINUED. THE PRODUCT IS THE PWA + THE CHROME EXTENSION + THE HELPER. BUILD NEW FEATURES FOR THOSE ONLY; DO NOT ADD DESKTOP-APP CODE.** The helper is still built from this repo (`helper/` on Windows, `--volume-helper` of the exe on Linux).

`roadmap.txt` is the spec. This file says who owns what and how the parts talk.

| Path | Holds |
|---|---|
| `shared/types.ts`, `shared/defaults.ts` | The contract. Do not change without asking the guide. |
| `shared/math.ts` + test | All math, pure. The only copy. |
| `shared/boostcurves.ts` + test | The volume boost curve types (after RawAccel's styles) and their least squares fit. |
| `shared/magic.ts` + test | Magic value finder: ISO 226:2003 contours and the fit of the groups' curves to them (roadmap.txt). |
| `server/` | Bun server. Entry `server/main.ts`; system volume behind `server/system-volume.ts`, one reader per OS (Windows can also set it, see Safety). |
| `build.ts`, `appimage.ts`, `package.json`, `tsconfig.json` | Dev and `.exe` build; `build.ts` also writes the version and commit into `server/embedded.gen.ts`. `appimage.ts` packs the Linux AppImages (pinned runtime plus `mksquashfs`). |
| `shared/openjoc.ts`, `shared/openjoc-hrtf.ts`, `stubs/openjoc-eac3/`, `web/core/web/spatial.ts`, `vendor/openjoc/` + tests | E-AC-3 / Atmos through OpenJOC (WASM). `openjoc.ts`: the wrapper (decode / flush / free, planar PCM) and `configureOpenJoc(setup)`, the hook the override reads. `stubs/openjoc-eac3` replaces `@audio/decode-eac3` (package.json overrides), so decode-mp4 / decode-webm reach OpenJOC; The legacy server's measure child never calls `configureOpenJoc`, so there the override just throws "not set up" (the song is unmeasurable, as with the old empty stand-in); the server library skips raw `.ec3` / `.eac3` files (`server/library.ts`). `openjoc-hrtf.ts`: the pinned head-model files, size and SHA-256, and the checked download with an injected cache and fetch. `web/core/web/spatial.ts`: decoding for the measuring worker (`/openjoc.wasm` from the PWA, head model read from Cache Storage `openjoc-hrtf`). `vendor/openjoc/openjoc.wasm` and `BUILD.json` are committed, the rest of that folder is not (`scripts/build-openjoc-wasm.ts`). |
| `shared/spatial/` + tests | Spatial songs as a seekable WAV. `units.ts`: the AU table (offsets, sizes) of an MP4 / fragmented MP4 / raw E-AC-3 file from a random-access reader, reading only the boxes it needs. `stream.ts`: `spatialWav()` makes the WAV for a byte range, decoding one AU per pull (restart 3 AUs before the start, drop preroll, cut to the bytes asked, zero-pad the end), `DecoderPool`, `parseRange`. No Node/Bun APIs, so a service worker can use it. |
| `server/update.ts`, `server/update-pick.ts` + tests | Self-update from GitHub releases; `pickUpdate()` is the pure choice of release. State in `DATA_DIR/update.json`. |
| `.github/workflows/release.yml`, `.github/*.sh` | CI: build, smoke test, draft release, publish. |
| `web/index.html`, `web/main.ts` | Mounts `web/App.svelte`. |
| `web/core/` | Client core: API calls, settings store, queue, audio chain. No UI. |
| `web/core/platform.ts`, `web/core/backend*.ts`, `web/core/web/` | Desktop or web: one flag (`isWeb`, `features`, set by the web build's define). `backend.ts` is the interface for every route below; `backend-server.ts` calls the server, `backend-web.ts` uses the browser (IndexedDB, picked files, localStorage). The bundle holds only the one it needs. |
| `server/volume-helper.ts`, `server/helper-startup.ts`, `shared/helper.ts` + test, `web/core/helper.svelte.ts` | The volume helper (`--volume-helper`, see below), its opt-in start at login (Windows) and the web version's link to it (`helper.connected`, which `features.systemVolume` follows on the web). |
| `extension/`, `shared/extension.ts`, `web/core/extension-link.ts` | The Chrome extension (Dreepy's chain on a tab, `extension/README.md`; `extension/messages.ts` has its internal messages; `extension/zip.ts` makes the Web Store zip), its pinned id (`EXTENSION_ID`, which the helper also allows) and the PWA's push of the settings and the current mode to it. The page can also ask `status`, `live` (live correction) and `webVolume` (the tabs' volume in Web volume mode, kept in the extension). In Web volume mode, or when no system volume is read, a tab follows the web volume (`playerVolumeDb` = the web volume, gear estimated); otherwise the system volume (the tab keeps its own volume). |
| `helper/DreepyHelper.cs`, `scripts/build-helper.ts` | The volume helper as a tiny Windows tray program (C#, built by the compiler in Windows; the build compiles every `helper/*.cs`): the same protocol as `server/volume-helper.ts` plus `GET /api/status` and `PUT /api/autostart`; installs itself and `dreepy-helper:`. Keep its two allowed origins in step with `shared/helper.ts`. |
| `shared/global.ts` + test, `helper/global-vectors.json`, `scripts/gen-global-vectors.ts` | Global mode (docs/next/GLOBAL.md): the table and status types, the table lookup and the applied-gain formula shared with Linux, and the test vectors (made from the TypeScript tracker and meter) that the C# port must reproduce. Run the generator again when `shared/liveCorrection.ts` changes. |
| `helper/Global.cs`, `LiveTracker.cs`, `Capture.cs`, `EqualizerApo.cs`, `Diagnostics.cs`, `SelfTest.cs` | Windows global mode in the helper: the controller, routes `GET/PUT /api/global` and `PUT /api/global/table` (and the `global` WebSocket message), the port of `LiveTracker`/`LiveMeter`, WASAPI loopback taps (process loopback, endpoint loopback as fallback), the edit of Equalizer APO's `config.txt` and `dreepy.txt`, and the hidden `--capture-test`, `--feedback-test`, `--self-test <file>`. Settings and table: `%LOCALAPPDATA%\Dreepy\global.json`. |
| `server/global-linux.ts`, `easyeffects.ts`, `linux-capture.ts`, `easyeffects.test.ts` | Linux global mode, run by `--volume-helper` (`server/volume-helper.ts`): the controller (mirrors `helper/Global.cs`: table lookup, both loudness modes, peak per track, writes at most 4 a second and only for 0.3 dB, flat on disable, signals and start; settings and table in `<data dir>/global.json`), the EasyEffects socket (`$XDG_RUNTIME_DIR/EasyEffectsServer`; pure reply parsing and command planning, only changed values are sent), and the capture (`parec` of `easyeffects_sink.monitor`, `pw-record` as fallback, silence from the clock when the stream stalls). Dreepy controls only the last Equalizer effect and only when there are two or more; band Type 1 bell, 5 low shelf, 3 high shelf, Mode 6 "APO (DR)" (the RBJ biquads of `filterResponseDb`), gain in `outputGain` (-36..36). The Linux app starts its own `--volume-helper` (detached, `$APPIMAGE` when set) when global mode is turned on and nothing answers on 4478. |
| `server/global-link.ts`, `web/core/global.svelte.ts`, `web/eq/GlobalSound.svelte` | Global mode in the apps: the desktop server forwards `/api/global` routes to the helper and passes its status to `/ws` (`global` message, null when the helper is gone); the page keeps the status (`globalMode`), pushes `buildGlobalTable(settings)` (`shared/global.ts`) debounced and when the helper (re)connects, and the Settings page "All system sound". While the status is `active`, `app.audio` (the engine's input) and the extension's tabs use `neutralLevel(...)`; `app.live` and the settings stay untouched. |
| `shared/mode.ts` + test, `web/core/mode.svelte.ts`, `web/core/modes.svelte.ts`, `web/core/ext.svelte.ts`, `web/player/ModeMenu.svelte`, `web/eq/Mode.svelte`, `web/eq/GlobalRows.svelte`, `web/eq/WebVolume.svelte` | The web version's one mode choice (Music, Music + browser tabs, Web volume, Whole computer). `shared/mode.ts`: the modes, their texts and needs, and `syncGear` (exact gear specs count only where the system volume is read, so in Music and Web volume the gear is "estimated" and the switched profiles are remembered). `mode.svelte.ts`: the state only (the picked mode kept in `localStorage` `dreepy.mode`; `computerOn` mirrors the helper's global switch and wins). `modes.svelte.ts`: what each mode needs and whether it is there (`availability`), `pickMode` (a greyed mode only opens its setup) and `setMode` (leaving Whole computer turns it off at the helper first). `ext.svelte.ts`: the extension's status, polled while a page that shows it is open, live correction and `setWebVolume`. `ModeMenu.svelte`: the button at the bottom left of the sidebar and of the settings nav, and its menu (with the web volume slider in Web volume). `Mode.svelte`: Settings, Mode, the setup rows (extension, helper, Equalizer APO) and the settings of the current mode only. `GlobalRows.svelte`: the Whole computer rows, shared with the desktop page `GlobalSound.svelte`. `WebVolume.svelte`: the web volume slider, in % like the player's. There is no separate Extension page. |
| `build-pwa.ts`, `web/pwa/`, `vercel.json` | The web version (PWA): `dist/pwa` with manifest, icons and service worker. `web/pwa/spatial-sw.ts` (+ test) answers `GET`/`HEAD /spatial/<id>.wav` with `spatialWav()` and takes its file, wasm and head model as injected deps; `spatial-sw-entry.ts` wires it to the worker and is bundled (iife) to `/sw-spatial.js`, which `sw.js` loads with `importScripts` (about 17 kB parsed at every worker start; the 1.7 MB wasm is read, and OpenJOC made, only at the first spatial request). `web/core/web/spatial-sw.ts` is the page's side. `web/core/web/spatial-worker.ts` (+ `spatial-measure.ts`, the message handling as a plain function, tested) is the module worker that measures Atmos songs off the page's thread, built to `/spatial-worker.js`; `spatial-client.ts` runs one job at a time in a fresh worker. `spatial-mode.ts` holds the setting, the head models in the cache and the render that plays; `spatial-state.svelte.ts` is the settings page's state and download. `scripts/e2e-spatial.ts` plays a spatial song in Chromium against the built PWA (not part of `bun test`). `web/core/install.svelte.ts` drives the Install app button (sidebar, Settings): the browser's offer, or a toast on installing by hand. |
| `shared/gain.ts` + test | Gain modes (High / Mid / Low / custom) on the preamp, and "Make it loud". |
| `scripts/screenshots.ts` | `bun scripts/screenshots.ts [outDir] [scene...]` writes the web version's screenshots (webp, into `docs/screenshots`) with an invented demo library, a fake helper and a fake extension (nothing reaches port 4478), driving Edge or Chrome over the DevTools protocol. `--check` runs behaviour checks (greyed modes, gear round trip, Whole computer on and off, the preview range, no dB on the main pages, no sideways scrolling). Needs `build:pwa`, and `build:extension` for the popups. |
| `web/tour/` | First-launch tour; steps point at elements with `data-tour`. |
| `web/App.svelte`, `web/player/`, `web/theme.css` | Player UI and app shell. |
| `web/eq/EqSettings.svelte` + `web/eq/` | Main settings and Equalizer, and `FindVolume.svelte` (opened from the Gear settings); each is shown in its own tab, or (UI V2 G0 option A) in one Settings window with the left nav `SettingsNav.svelte`, and unmounted when left. |
| `shared/profiles.ts`, `shared/gear.ts` | EQ and gear profiles (one generic implementation), the built-in profile fork; unknown-gear calibration. |

Svelte 5 with runes. Stores are `.svelte.ts` files.

## HTTP (JSON, same origin, 127.0.0.1 only; errors are `{ error: string }` with a 4xx/5xx)

| Route | Meaning |
|---|---|
| `GET /api/settings` → `Settings` | Server caps `playerVolumeDb` at `START_MAX_PLAYER_DB` once per launch |
| `PUT /api/settings` body `Settings` → `Settings` | Validate numbers and ranges; whole object |
| `GET /api/folders` → `Folder[]` | |
| `POST /api/folders` `{ path }` → `Folder` | Starts a scan |
| `POST /api/folders/pick` → `Folder \| null` | Native folder dialog; null if cancelled |
| `DELETE /api/folders/:id` | Drops its tracks from the database, never files |
| `POST /api/tracks/:id/gain` → `{ trackGainDb, loudnessLufs }` | Measure a song that has no gain (the file is not changed) |
| `POST /api/tracks/:id/profile` → `LoudnessProfile` | Loudness lab only: the scan-ahead analysis of a song (cached in `tracks.profile`, analysed again when `PROFILE_VERSION` changes) |
| `GET /api/replaygain` → `ReplayGainStatus` | Songs without a gain, "Measure all songs" progress |
| `POST /api/replaygain` / `DELETE` | Measure every song without a gain, one at a time / stop |
| `POST /api/scan` | Rescan; progress over `/ws` |
| `GET /api/tracks` → `Track[]` | Whole library; client groups and searches |
| `GET`/`HEAD /spatial/:id.wav` (web only, the service worker) | The seekable WAV (`shared/spatial`) for a song the page handed to the worker; the page's `x-spatial-render` header says which render |
| `GET`/`HEAD /api/tracks/:id/audio` | Range support, only inside library folders |
| `GET /api/tracks/:id/art` | Embedded art or folder cover, 404 if none |
| `GET /api/playlists` → `Playlist[]` | |
| `POST /api/playlists` `{ name }` → `Playlist` | |
| `PUT /api/playlists/:id` `{ name?, trackIds? }` → `Playlist` | |
| `DELETE /api/playlists/:id` | |
| `GET /api/curves` → `CurveInfo[]` | Built-in ids: `kasier`, `iem-df-tilt-0.4-bass-8`, `iem-df` |
| `GET /api/curves/:id` → `CurveData` | |
| `POST /api/curves` `{ name, kind, text }` → `CurveInfo` | Import a measurement or target |
| `GET /api/update` → `UpdateStatus` | Updater state (also pushed over `/ws`) |
| `PUT /api/update` `{ auto?, channel? }` → `UpdateStatus` | `channel` is `release` or `commit`; turning auto on or changing the channel checks at once |
| `POST /api/update/check` → `UpdateStatus` | Checks (and installs, when auto is on); progress over `/ws`. 409 if unsupported |
| `POST /api/update/install` → `UpdateStatus` | Installs the update that was found; 409 if none |
| `POST /api/update/restart` | Only when installed: stops the server, starts the new copy with `--updated`, exits. 409 otherwise |
| `GET /api/brir` → `{ name, enabled, gainDb }` | The BRIR convolution file and options (`server/brir.ts`, stored in `DATA_DIR`) |
| `PUT /api/brir` `{ enabled?, gainDb? }` / `DELETE` | Options / remove the file |
| `POST /api/brir?name=` raw WAV body → state | Store the file (switches it on); `GET /api/brir/file` returns it |
| `PUT /api/system-volume` `{ db }` → `WindowsVolume` | Windows only: sets the master volume (clamped to the endpoint's range); 409 if it cannot. The web version sets the player volume instead |
| `GET /api/global`, `PUT /api/global`, `PUT /api/global/table` | All system sound: forwarded to the volume helper on 4478 (`SEV_HELPER_PORT` overrides). 503 `helper not running`, 501 the helper has no such route (needs an update), the helper's own 4xx otherwise; the table is checked here too (64 KB) |
| `GET /ws` | `ServerMessage` (`windowsVolume`, `global`, `scan`, `curves`, `update`) |

## Volume helper (`Dreepy --volume-helper`)

A mode of the exe for the web version (PWA) and the extension, which cannot read the system volume. It opens no window, library or main server: only `server/system-volume.ts` (the same readers as `/ws`) on `127.0.0.1:4478` (`HELPER_PORT` in `shared/helper.ts`; env `SEV_HELPER_PORT` overrides it for tests). A second helper on the port exits quietly. Every request needs a `Host` of ours and an `Origin` that is allowed, else 403: the PWA domains in `HELPER_PWA_ORIGINS` (`https://dreepy-inky.vercel.app`), `chrome-extension://<EXTENSION_ID>` (the pinned id of `shared/extension.ts`), and extras from `--allow-origin=<origin>` or the env var `DREEPY_HELPER_ORIGINS` (comma separated). Allowed origins get CORS and `Access-Control-Allow-Private-Network: true` (Private Network Access, so an https page may reach localhost); `OPTIONS` answers the preflight.

Start with the system (opt-in, Windows): `Dreepy.exe --volume-helper --install-startup` writes `HKCU\Software\Microsoft\Windows\CurrentVersion\Run\DreepyVolumeHelper` (no admin) with `"<exe path>" --volume-helper`; `--uninstall-startup` removes it (`server/helper-startup.ts`). The Windows exe is built with `--windows-hide-console`, so the helper shows no console. macOS and Linux: see `extension/README.md` (LaunchAgent, autostart `.desktop`).

| Route | Meaning |
|---|---|
| `GET /ws` | `ServerMessage` `windowsVolume` only: on connect, then on change (same message as the app's `/ws`) |
| `PUT /api/system-volume` `{ db }` or `{ scalar }` → `WindowsVolume` | The same route and safety rule as the app's: Windows only, for the Gain feature; 409 if it cannot. Nothing else is settable |
| `GET /api/global` → `GlobalStatus`, `PUT /api/global` `{ enabled?, loudness?, eq? }` → `GlobalStatus` | Global mode (`shared/global.ts`): Windows tray helper (Equalizer APO) or this helper on Linux (EasyEffects); elsewhere `supported:false`. Enabling sets it up (APO: backup, include line; EasyEffects: finds Dreepy's Equalizer). Switches and table are kept in `global.json` |
| `PUT /api/global/table` `GlobalTable` → `GlobalStatus` | The table the helper looks up (rows: gain -120..30, the rest -30..30; body limit 64 KB, this route only; 400 with the reason when invalid). `/ws` also sends `{ type: "global", status }` on connect and on change, at most twice a second |

`web/core/helper.svelte.ts` (started by `backend-web.ts` `listen`) connects when the helper runs, retries quietly (every 30 s, every 5 s once it has been seen, and on focus; not while the page is hidden; the browser may still log the failed connection itself) and sets `helper.connected`; `features.systemVolume` (`platform.ts`) is then true on the web and the system-volume calls of `backend-web.ts` go to the helper.

## Client core (`web/core/index.ts`)

```ts
export const app: {              // reactive ($state), import and read anywhere
  ready: boolean; error: string | null;
  settings: Settings;            // mutate freely; saved debounced, audio follows at once
  windowsVolume: WindowsVolume;
  scan: ScanStatus; folders: Folder[]; tracks: Track[]; playlists: Playlist[]; curves: CurveInfo[];
  readonly live: MathResult;     // $derived from computeLevel(): what the audio chain is using now
};
export const player: {           // reactive
  queue: Track[]; index: number; readonly current: Track | null;
  playing: boolean; timeSec: number; durationSec: number; shuffle: boolean; repeat: "off" | "all" | "one";
  loop: { startSec: number; endSec: number } | null;   // Set by ear passage loop
  /** Set by ear: fixed group boosts by group id, replaces the volume curve while not null (only during the flow). */
  boostOverride: Record<string, number> | null;
  playTracks(tracks: Track[], startIndex?: number): void;
  playNext(t: Track[]): void; addToQueue(t: Track[]): void; removeAt(i: number): void; move(from: number, to: number): void; clear(): void;
  jumpTo(i: number): void; toggle(): void; next(): void; prev(): void; seek(sec: number): void;
};
export const api;                // typed wrappers for every route above; folder/playlist calls also refresh `app`
```

## Decisions the roadmap leaves open

- **Clip cut, one pass:** `d` and the boosts use the level before the cut. The cut is applied and shown after them (`finalLevelDb`).
- **Peak boost** is the highest point of the combined response of fixed and volume filters, at least 0.
- **Songs without a gain** are measured before they play (a short child process of the app, `--measure`, decodes the file and measures it; files are never written to). The player also measures the other such songs in the queue in the background. If that fails they get a fixed -8 dB, so they are not 8 dB louder than the others.
- **Atmos songs (E-AC-3) are measured through OpenJOC**, never by the browser's or the OS's decoder. The render is binaural (SADIE II D1 / KU100) when the head model is in the cache or can be downloaded, else the stereo downmix, and the gain remembers which (`Track.spatial`, `Track.spatialRender`; web only, the legacy desktop app has no such columns in use): a binaural song reads about 6 dB louder than its stereo render, so a gain is only right for the render it was measured with. Only the wasm without a head model inside is shipped; the 18 MB head model is downloaded once, only when binaural is used, and checked against a pinned SHA-256. Playback follows the setting `Settings.spatialMode` (headphones KU100 / KEMAR, or stereo; default KU100; absent or invalid = default; `shared/spatial/config.ts`): the render that plays is the setting, or stereo while its head model is not downloaded. A song's gain counts only when `spatialRender` equals the render that plays, else it counts as unmeasured. A spatial song never waits for a measure (a binaural one takes about 90 s): it plays at once with a provisional gain (the stereo gain -6 dB for a binaural render, a gain of another render as it is, else `FALLBACK_GAIN_DB`), measured in the background in a worker; the gain is frozen at load (`player.spatialPlay`) and the measured one applies from the next play. Changing the setting makes the spatial songs count as unmeasured.
- **A gain never changes while its song plays.** There is no album mode.
- **Set by ear** boosts are for a group's largest filter (by absolute value); its other filters scale in proportion. A result is kept in `settings.earResults` (global, newest first, 30 at most) and fitted by `earFit()` in `shared/math.ts` to a curve of the picked type (`shared/boostcurves.ts`, Power by default) that is full at the quietest level (least squares in dB over all points); while the flow runs, `earBoostAt()` blends the steps' gains for what you hear. The draft lives in `web/eq/earSession.svelte.ts`.
- **Magic value finder** forks the built-in profile itself (`forkBuiltin()` right after `applyMagic()`), so it knows the new profile and its Undo can remove it again.
- **The built-in profile** (`BUILTIN_ID`, `app3`) is never edited: `forkBuiltin()` (`shared/profiles.ts`) moves an edit of it into a new profile. The client does it in an effect (`init()` in the store, before the save), the server in `validateSettings`, which also puts a pristine built-in first, migrates the old `custom` profile and is idempotent.
- **Updates:** the exe's version and commit are in `embedded.gen.ts` (`build`); `Dreepy --version` prints it as JSON. `--updated` marks a restart after an update: no second-instance check, no new window, and the port is retried for a few seconds. A new file is downloaded beside the app, checked (SHA-256 from GitHub, size, and its own `--version`), then swapped in; the old file is kept as `.old` until the next start. Release tags are `v<version>`; commit builds are pre-releases tagged `commit-<unix time>-<sha7>`.
- **Launch volume** is capped at `START_MAX_PLAYER_DB` (0 dB, full) once per launch. Playback never starts by itself.
- **Levels are shown in %** over the range from the quietest to the loudest marker (`levelRange`, `fmtLevel` in `web/eq/util.ts`; 100% is where the boost ends, `Flat at`). The `Settings.levelUnit` field is kept so stored settings stay valid, but the UI does not read it. The player volume and the web volume are shown as the slider's position in %. The Gain button keeps dB.
- **The preview range follows the level.** The chart of the Volume change preview (`web/eq/BoostChart.svelte`, from `chartRange` in `web/eq/util.ts`) grows smoothly, by at most 3 dB at a time, when the level shown or a dot lies outside its usual range, and goes back when it returns. Above 100% the boost is 0.

- **Loudness lab (experimental, off by default; `Settings.loudnessLab`).** The DSP core is `shared/loudness/` (specs in `docs/specs/`; `plan.ts` is the gain planner, tilt rule and adaptive EQ). The analysis runs only when the lab is on: the same `--measure` child (`--profile`, `server/decode-measure.ts`) or the page (`backend-web.ts`) runs `LoudnessAnalyzer` on the decoded PCM, and the `LoudnessProfile` is cached with the song (`tracks.profile` / the IndexedDB track). Playback: `web/core/store.svelte.ts` swaps the song's gain for the ISO-weighted one (iso-static and up; in hybrid the volume groups are off), and `web/core/lab.ts` follows the playback position about ten times a second and drives the engine's lab stage (`Engine.setLab`: a gain and adaptive filters after the ReplayGain). Settings page: Advanced, "Experimental: loudness lab" (`web/eq/LoudnessLab.svelte`); `cleanLab` (shared/loudness/config.ts) makes a saved value safe, so absent or invalid means off.

- **Spatial playback is a rendered WAV, not the file** (`shared/spatial/`). A player seeks by byte range, so OpenJOC restarts 3 AUs before the wanted sample (bit-identical to a continuous decode, 0.1 ms reset on a pooled decoder; a new binaural decoder costs 140-600 ms) and nothing is decoded ahead of what the player pulls. WAV sample t is decoder output t + the renderer's latency; the WAV has exactly AUs x 1536 samples.
- **Web: the service worker renders it** (`web/pwa/spatial-sw.ts`). A worker cannot open the user's files, so before playing, the page posts `{ id, file, render }` (a `File` is a cheap reference) to the controlling worker, which keeps the last 4 songs and reads with `file.slice()`; if it was restarted and gets a request for an unknown id, it asks the requesting client (`clientId`, a MessageChannel, 3 s) and the page answers from `backend-web.ts`. On the first visit the page waits (5 s) for the worker to control it; with none (no SW support) the song fails with a plain message (`spatialError()`). The head model is only read from the `openjoc-hrtf` cache (never downloaded in the worker; the sw.js cleanup only touches `dreepy-` caches): missing means stereo. One decoder is made ahead per render, so the first request costs about 1.2 s (cold), later ones 0.4-0.5 s.
- **Which render plays, and the BRIR.** The worker answers with `x-spatial-render` (`stereo`, `binaural-ku100`, `binaural-kemar`): the render the page asked for in `handOver`, which is the setting's (stereo without the head model). The store reads it with a HEAD before it sets the source (a spatial song only), and `Engine.setBrirBypass()` skips the BRIR convolution while the render is binaural (web only; the legacy desktop app is untouched), so the sound is not virtualised twice; stereo renders and other songs keep it. Chosen over deciding in the page because the worker's default (head model cached or not) is not known to it.
- **Recovery (web only).** If the element errors on a spatial song (the worker was stopped mid-stream and the next seek fails), the store reloads the source once at the saved position and resumes if it was playing; at most two reloads (the count resets after 30 s of playing), then the usual "Cannot play" error.

## Safety

- The system volume is only set on Windows, by `setWindowsVolume()` (`server/windows-volume.ts`, `PUT /api/system-volume`), and only when the user moves the Equalizer preview level with "Sync with volume" on. The user asked for this. No other code sets it.
- Never play audio while developing or testing. While developing, never write in the real Equalizer APO `config` folder: tests use a temp folder through `DREEPY_APO_CONFIG`, the helper with `--portable`, another port (`SEV_HELPER_PORT`) and `DREEPY_HELPER_DATA`; never run a real install of the helper or write its registry keys. Do not stop a program you did not start.
- At run time, global mode (docs/next/GLOBAL.md) may write only `dreepy.txt`, one `Include: dreepy.txt` line in `config.txt` and a backup of it (`config-before-dreepy.txt`), and only after the user turned global mode on. The EQ file goes flat on start, quit, disable, uninstall, session end and unhandled errors; uninstall removes the line.
- Tests and dev runs set `SEV_DATA_DIR` to a throwaway folder.
