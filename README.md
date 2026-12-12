# Dreepy

A local music player with volume-dependent EQ: as you turn down, bass and treble rise, like AirPods do. At the "flat" level it adds nothing.

Svelte front end, Bun back end, shipped as one file per platform. Status: **version 1 built, not yet tested with sound.** Build with `bun install` and `bun run build`; the app is `dist/Dreepy.exe`.

## Scope

**Version 1**
- Player: folder scan, albums, artists, search, queue, playlists, ReplayGain (always on, track gain)
- EQ page: preview, profiles, volume groups, fixed filters, gear, live math, Set by ear
- Reads the system volume live
- Covers are served as small WebP copies cached in the `covers` folder of the data folder; it is safe to delete

**ReplayGain:** every song plays at -18 LUFS, using its track gain tag. There is nothing to choose. Gains already in the files are read into the app's database by the library scan, so those songs are never measured again. A song without a gain is measured by the app before it plays, and the other such songs in the play queue in the background, one at a time. The app decodes the file in a short second copy of itself (so a broken file cannot hang or crash the app) and measures it with the ITU-R BS.1770 method (@audio/loudness). Nothing is written to the music files: the result is kept in the app's database. Library settings has "Measure all songs" for measuring the whole library at once. Only if a song cannot be measured is -10 LUFS assumed (-8 dB gain). Why there are no loudness gates or followers of our own: [gate.txt](gate.txt).

**Not in version 1:** lyrics, Last.fm, Discord, EQ for YouTube or other apps, Equalizer APO.

**Roadmap**
- [ ] **Double-check version 1.** It was only checked lightly:
  - UI against Hummingbird: sizes, colours, fonts and behaviour are a rough match, not compared in detail
  - Everything with sound: playback, volume ramps, ReplayGain, song changes, clip cut, Set by ear
  - Player features: search, playlists, queue editing, menus, shortcuts, folder picker
  - Real music: tags, cover art, large libraries, switching audio device
- [ ] Test the Linux and macOS builds, and add their folder dialogs (see Platforms)
- [ ] PWA (installable web version): basically the same app, plus a warning not to change the system volume (see Platforms)
- [ ] **Restudy how AirPods Pro 3 (APP3) handle volume-dependent EQ**, and compare with what the app does
- [ ] **Look again at the EQ preamp and Pre Gain logic.** It isn't clear to the user when the sound clips, or when the app turns it down to prevent that. Two similar names (Preamp is set by the user, Pre Gain is automatic), and the cut assumes every song peaks at full scale, so it can cut more than needed. See step 4 of the math.
- [ ] **Two experimental ways to measure a song's loudness**, next to LUFS, which stays the default. Each still gives one gain for the whole song. Compare them by ear, starting with the songs where they disagree most:
  - **ISO 226-weighted loudness:** LUFS with the same blocks and gates, but the ISO 226:2023 equal-loudness curve instead of K-weighting. It may judge bass-heavy songs better at low volume. Needs one fixed listening level (the flat level) and a shifted scale, so an average song keeps its volume. Not a standard, and unproven for music; details in [gate.txt](gate.txt)
  - **Loudest parts:** the loudness of the loudest 10% of 3-second windows, so choruses match between songs. Songs with one big moment would play quieter overall
- [ ] **Nicer top bar** (later). Today: the browser's own title bar, forced dark. Options, smallest first:
  - Install as an Edge app and use window controls overlay: the content reaches the top, with only the window buttons in the corner. Needs a one-time install and a toggle in the title bar; try this first (untested)
  - Our own window with WebView2 (built into Windows 11): fully custom bar; replaces how the window opens, Windows only
  - Move to Electron or Tauri: fully custom on all platforms; changes how the app is built (Electron is much bigger, Tauri adds Rust)

## Platforms

| Platform | Status | Build | Output in `dist/` |
|---|---|---|---|
| Windows | Supported | `bun run build` | `Dreepy.exe` |
| Linux | Built, **never run** | `bun run build linux` (on Linux with `squashfs-tools`) | `Dreepy-x86_64.AppImage`, `Dreepy-aarch64.AppImage`. On other systems the build keeps the raw `Dreepy-linux-x64`, `-arm64`; the AppImages are made by CI |
| macOS | Built, **never run** | `bun run build macos` | `Dreepy-macos-arm64`, `-x64` |
| Web (PWA) | Planned: basically the same app. Not built | | |

`bun run build all` makes everything. Any OS can build the others; Bun downloads each target's runtime the first time.

**Sharing these builds means following the GPL.** The AAC decoder built into them is GPL-2.0. The source of every build is this public repository. See [THIRD_PARTY.md](THIRD_PARTY.md).

### Linux and macOS
| Part | Linux | macOS |
|---|---|---|
| Live system volume (read only) | `pactl`, else `wpctl`, read twice a second | Core Audio. Outputs without their own volume control (many HDMI ones) count as unavailable, 0 dB |
| App window | Edge, Chrome, Chromium or Brave, else the default browser | the same |
| Folder dialog | Not yet: type the path | Not yet: type the path |
| Data folder | `$XDG_DATA_HOME` or `~/.local/share` | `~/Library/Application Support` |

To run the AppImage, make it executable first:

```sh
chmod +x Dreepy-x86_64.AppImage
./Dreepy-x86_64.AppImage
```

It needs no FUSE library, but it needs `fusermount` (package `fuse3`, or `fuse`). Without it, run it with `--appimage-extract-and-run`; then it cannot update itself. The folder where the app lives must be writable, or it cannot update itself.

On macOS the builds are not signed with a developer certificate, so also remove the download block:

```sh
xattr -d com.apple.quarantine Dreepy-macos-arm64
```

(also `chmod +x` it first.)

Still to check on real machines: that each build starts, that the volume is read correctly, and that the dB value of each volume step matches what you hear, since the EQ depends on it.

## Updates

The app updates itself from this repository's GitHub releases. It checks a few seconds after start and every 6 hours, downloads the new file beside the app, checks its SHA-256 and that it starts, then swaps it in. The new version starts the next time you open the app, or at once with "Restart now" (this stops the music). Settings are in Main settings, Updates.

- **Latest release** (default): the newest `v<version>` release, if its version is higher than yours. Never goes back.
- **Latest commit**: the newest build of the `main` branch (a `commit-<time>-<sha>` pre-release). Only the newest 3 are kept.
- **Update automatically** can be turned off: "Check now" then only checks, and "Install" installs.
- Only a built copy updates. On Linux that is the AppImage; the folder it lives in must be writable. The checks use GitHub without signing in, which allows 60 per hour per address.

To publish a release: raise `version` in `package.json` (for example to `0.8.0`), commit, tag it `v0.8.0` and push the tag. The `Release` workflow checks the tag matches `package.json`, builds every platform, tests them and publishes the release once everything is in. Every push to `main` publishes a commit build the same way.

### Web version (PWA)
Basically the same app, installable from the browser: a static site with no server. It could not be the current server put online: that one has no login, reads local files and only answers this PC.

| Feature | On the web |
|---|---|
| EQ page, profiles, live math | Yes |
| Playback and EQ | Yes, for files picked in the browser. They stay on the device and are not uploaded |
| System volume | No browser can read it: set it once by hand, then leave it alone and use the player volume |
| Library | Re-picked on each visit; Chromium browsers may be able to remember a folder |
| Playlists, settings, imported curves | Stored in the browser |

**System volume warning:** the EQ is only right while the system volume stays where it was set. The PWA says so, and flashes red (or something like it) when a volume key is pressed, with a way to enter the new volume. Limits to check: a page can only see volume keys on some systems and while it has focus, and never sees changes made with the taskbar slider, a headset or most phone buttons. So the reminder must always be visible, not only the flash.

## Design reference

Follow the layout, features and feel of [Hummingbird](https://github.com/hummingbird-player/hummingbird) (Rust/GPUI, Apache 2.0), reviewed at commit `1d7542a`. Its Rust code is a reference, not a dependency. If code or assets are ported, keep the Apache 2.0 licence text and credit it. Most useful there: `docs/screenshot.png`, `docs/theming.md`, `src/ui/library/`, `src/ui/equalizer/`, `src/playback/dsp/equalizer.rs`, `src/settings/replaygain.rs`.

## Architecture

- **Bun server**, bound to `127.0.0.1` only: library scan, `bun:sqlite`, audio with Range support, Windows volume, settings. Only serve files inside library folders the user added.
- **Svelte UI**, imported as HTML and embedded with `bun build --compile --windows-hide-console`.
- **Window:** Bun has none, so open Edge in app mode (`msedge --app=...`).
- **Folder dialog:** the Explorer dialog (`IFileOpenDialog`) through `bun:ffi`, shown by a short-lived second copy of the app (`--pick-folder`) so the server never blocks.
- **System volume:** one reader per platform behind `server/system-volume.ts`. Windows: `bun:ffi` calling Core Audio, read about 10 times a second, pushed over WebSocket only on change. Bun's docs call `bun:ffi` experimental; if it is unstable, swap in a small N-API add-on. Keep it behind one module.
  - `MMDeviceEnumerator` CLSID `BCDE0395-E52F-467C-8E3D-C4579291692E`, `IMMDeviceEnumerator` IID `A95664D2-9614-4F35-A746-DE8DB63617E6`, `IAudioEndpointVolume` IID `5CDF2C82-841E-4546-9722-0CF74078229A`
  - Vtable slots: `GetDefaultAudioEndpoint` 4, `IMMDevice::Activate` 3, `GetMasterVolumeLevel` (dB) 8, `GetMasterVolumeLevelScalar` 9, `GetMute` 15, `GetVolumeRange` 20
  - Seen on this PC: Dawn Pro 2 ranges from -60 to 0 dB; 16% is -26.4 dB
- **Audio (Web Audio):** media element → ReplayGain → fixed filters → volume filters → clip cut → player volume → output. Use peaking `BiquadFilterNode`s and ramp changes over about 30 ms so nothing clicks.

## The math

All levels are in dB, so they add.

### 1. Level at the ear

| Term | Source | Default |
|---|---|---|
| Sensitivity (named for IEM, headphones or speakers) | Gear setting, dB/Vrms | 121 (Tanchjim Kasier spec) |
| DAC output (amp output for speakers) | `20·log10(Vrms)` | 4.1 Vrms = +12.3 (Dawn Pro 2 spec, 4.4 mm) |
| DAC volume | Fixed by the user, not readable | 0 (100%) |
| Windows volume | Live | e.g. -26.4 |
| Player volume | Live | e.g. -18 |
| Song loudness before gain | Measured by the app, else `-18 - track gain` from the tag | -10 only if it could not be measured |
| ReplayGain applied | track gain + preamp | makes the two song rows total -18, with no preamp |
| Clip cut | See step 4 | 0 or negative |

`level = sum of the rows`

**Unknown gear:** when the sensitivity and DAC volume are not known, the three gear rows are replaced by one row, "Set up by ear", `referenceDb`. "Find my volume" sets it: at the loudest comfortable volume the level is taken as `comfortDb` (80 by default, an assumption, not a measurement), so `referenceDb = gear base + (comfortDb - level now)`, where the gear base is `referenceDb`, or sensitivity + DAC output + DAC volume. The markers shift so the loudest, the volume cap, sits at `comfortDb`. Switching the mode, or changing `comfortDb`, shifts the markers so they keep the same real loudness.

121 + 12.3 = 133.3 dB is the top of the scale, not a real output: the amp runs out of power near 124 dB in this IEM.

### 2. Distance below flat

`d = max(0, flatAt - level)`, with `flatAt` the level of a volume marker (the loudest, "Dangerously high", by default), or your own number.

`flatAt` is a preference.

### 3. Boost

For each group, `u = clamp(d / fullAt, 0, 1)`, where `fullAt` is the distance from flat down to a marker or to a level you type (in dB, such as 57). The default groups have a number of dB below flat instead, also used when the marker or level is not below flat. Then:

- **Power:** `u^p`
- **Steady:** `u`
- **Fast start:** `(1 - e^(-3u)) / (1 - e^-3)`

Each filter's gain is `maxGain × curve(u)`.

### 4. Clip cut

`cut = -max(0, peak boost of all filters + ReplayGain applied + player volume)`

Compute the boost without the cut first, then apply the cut. One pass is enough. Windows volume comes after the digital signal, so it does not create headroom.

### Profiles
An EQ profile is a set of volume groups and fixed filters. One is built in: **Roughly AirPods Pro 3** (id `app3`), with the values below. It is always there, first in the list, and never changes: it cannot be renamed or deleted, and the first edit of anything in it (a gain, a group, a band, Reset) saves everything in a new profile, **Custom Roughly AirPods Pro 3** (then `(2)`, `(3)`...), which becomes the active one. The edit can be undone in the EQ tab. Your own profiles are named, copied (New), renamed and deleted as before; deleting one goes back to the built-in profile. The New button stops at 20 profiles of your own (the built-in one and forks do not count; the file may hold 100). The active profile is edited in `settings.groups` and `fixedFilters`; the saved entry is brought up to date before switching. Settings from before this: the old profile `custom` is dropped when it still holds the defaults, else it is kept as Custom Roughly AirPods Pro 3.


Filters are RBJ peaking, or low and high shelves with Q.

**Volume groups** (AirPods Pro 3 shape, Apple's fitted powers: bass 1.41, treble 1.13).

| Group | Filter | Max gain | Curve | Full at |
|---|---|---|---|---|
| Bass | 31 Hz, Q 0.36 | +9.7 dB | Power 1.41 | 18 dB below flat |
| Treble | 9100 Hz, Q 1.5 | +6.0 dB | Power 1.13 | 18 dB below flat |

Check values:

| d | Bass | Treble |
|---|---|---|
| 5 | 1.59 | 1.41 |
| 9 | 3.65 | 2.74 |
| 15 | 7.50 | 4.88 |
| 18+ | 9.70 | 6.00 |

**Default fixed filters (Kasier):** 450 Hz Q 0.7 +2 dB; 2600 Hz Q 3 -1 dB; 7000 Hz Q 1.5 -3 dB.

### What is measured and what is assumed
- The AirPods shape and powers are fitted to 5 measurements in `data/airpods-pro-3`. The powers are per macOS volume **step**.
- Dividing by 18 dB assumes every step is the same size. The 18 itself comes from matching Apple's bass to ISO 226:2003. The real dB per step is unknown.
- Below 4/16 nothing was measured, so the boost is held at its maximum.
- Kasier and Dawn values are manufacturer specs, not measurements of these units.

## EQ page

It opens as a tab beside the library, as do the Library settings: the Library tab is one click away, and the x (or middle click) closes a tab.

Two tabs that can both be open: **Main settings** (Gear, Volume markers, ReplayGain, Live math, then export and reset, one scrolling page). A third page, **Find my volume**, opens from the Gear settings only and **Equalizer** (tabs: Preview, EQ, Set by ear). In the player bar, the equalizer button opens the Equalizer and the gear button opens Main settings; a button leaves its tab when it is already shown. The Preview tab holds the preview (a switch shows the frequency response preview or the volume change preview, with the same level slider under them), the profile (its groups, then the Set by ear results) and the EQ summary, in that order.

- **PEQ:** the band editor for the profile's fixed filters (volume groups are edited under Preview), with columns with gain, frequency, Q and the type picked from a menu (a click anywhere else in the type box turns the band off or on, and a band that is off is grey but still editable), plus the preamp (set only here; Main settings links to it), undo, Reset (a blank EQ: removes all bands of the profile, after asking), and import / export in the Equalizer APO text format. No AutoEQ, and nothing is written to the DAC.
- **Preview:** the same graph as the EQ tab (shared component) with the dashed target on top and a horizontal level slider under it. Lines: IEM + EQ (fixed filters, yellow) and IEM + EQ + volume EQ, following the real switches (volume EQ has no switch of its own: it is always on). The slider (loud is on the left, markers as names under it) previews by default and can follow the live level.
- **Target alignment:** the target files are near 0 dB and the measurements near 60 dB. Shift the target by the mean difference over 300 Hz to 3 kHz, log spaced (61.0 dB for Kasier with the tilted target).
- **Volume change preview:** each group's boost against level, loud on the left, from the quietest marker (less the margin set under Volume markers, 0 by default) up to flat, with a line at the preview level.
- **Volume groups:** curve, power, full-at, and any number of filters (frequency, Q, max gain; the type box turns a filter off or on, as in the EQ tab). A click on an empty part of a group's box turns the whole group off (grey, still editable, no boost, left out of Set by ear) or on. Add and remove groups. Every edit belongs to the active profile.
- **Fixed filters:** never change with volume. The app just calls them EQ.
- **Pre Gain (auto):** the clip cut of step 4, shown in the EQ tab with the peak boost and the room left. It stays at 0 while the player volume leaves enough room for the boosts.
- **Gear:** a gear profile (pick, rename, copy, delete; up to 20) holds everything about the gear and the markers: what you listen on (IEM, Headphones or Speakers, which only changes the names in the app), the IEM / headphone / speaker file, target file, sensitivity, DAC volts, DAC volume, flat at, the unknown-gear setup, the volume markers and the system volume warning. The preamp is global. The active gear profile is edited in `settings.gear`, `markers` and `volumeWarnPercent`, and its entry is brought up to date before switching, like EQ profiles. When a switch or the unknown-gear mode would let the volume cap go, the cut is first folded into the player volume, so the sound never jumps louder.
- **Find my volume:** for unknown gear. Play music, raise the player volume to the loudest comfortable level and press the button. That volume is counted as `comfortDb` (default 80, 50 to 110).
- **Export all settings:** at the bottom of Main settings, saves one JSON file with all settings (including the Set by ear results) and both kinds of profiles, library folders, imported curves and the window layout. Playlists and likes are not in it, and there is no import yet.
- **Volume warning:** a red triangle at the top right when the system volume is at or above a set percent (60 by default, set under Gear, per gear profile).
- **Live math:** every row of step 1 with its current dB, adding up to the level, then `d`, `u`, `u^p` and the resulting bass and treble, then the clip cut. It must use the same function as the audio path, never a second copy.
- **Player volume slider:** evenly spread in dB (about -60 to 0, with mute at the bottom), not linear amplitude.

### Volume markers
The user's own music, or a built-in test song (made in code, played through the same chain as music), is used to mark any number of named volumes (up to 20; absolute zero, low, mid, high and dangerously high by default). Markers show in the preview and can be picked for Flat at and for a group's Full at. The loudest marker is the volume cap: the player turns itself down so the estimated level never goes past it (the cap is off only while measuring, and without markers). With two markers at different levels, levels can be shown as a percentage from the quietest to the loudest, or in dB. Settings saved with the old five-slot range become markers on load.

### Set by ear
Tune the groups by ear at the volumes of your own markers. Any markers can be steps (two or more, the quietest and the loudest at least 6 dB apart, neighbours at least 1 dB apart; Low and High by default). In the Set by ear tab:

1. **Markers.** Turn on the markers to tune at ("Step"), play a 10 second loop ("Loop 10 s from here"), move the player volume until each feels right and press "Set to the level now" on its row. Warns for fewer than 2 steps, gaps that are too small, no loop or a song whose loudness could not be measured. The Next button names the first marker and says it changes the volume.
2. **One step per marker.** The volume moves to the marker (only by a click that says so: Next, a chip, or "Back to <marker>"). Drag each group's boost (groups with no enabled filter that is not 0 dB are left out). Every step starts from the preset curve at its level, so all have values from the start. What you hear between two markers is the straight-line blend of their gains (`earBoostAt`), kept up to date while you edit. If the level is more than 1 dB off the marker, a calm line says where you are, with a "Back to <marker>" button; nothing is blocked by it. Under the sliders the frequency response and the volume change graphs follow the live level and the gains (the volume change graph shows a dot at each step). An optional big level slider (hidden by default) moves the real volume, locked from the previous step's level to the next one's.
3. **Result.** Save result is on every step. The result goes to the history (global, newest first, 30 at most; Preview, Profile, "Set by ear results"). The chips at the top (Markers, one per step with a check when its gains were edited, Result) are all clickable once the markers are confirmed, so any step can be changed later; saving again updates the same result. "Edit" on a saved result loads it back into the flow (the volume does not move until you press "Back to <marker>").

The draft (song, loop, steps, gains) is kept in memory when you leave the tab: coming back shows Continue (same song needed) and Start over. Leaving clears the override and the loop and puts the player volume back only if it is now higher than at the start.

Boosts are in dB of the group's largest filter (by absolute value, like the math); its other filters scale with it. Only the differences between the levels matter, so errors in the gear specs cancel out.

**Fit.** A result (2 to 20 points: level and boost per group) is turned into a power curve that is full at the quietest level. With `u = clamp((flat - level) / (flat - quietest), 0, 1)` the boost is `gain × u^p`. The power is scanned from 0.2 to 4 in 0.01 steps; for each power the gain is the least squares one, `sum(b × u^p) / sum(u^2p)` (clamped to +-20), and the smallest squared error wins. There is no power to fit (the group keeps its own) when fewer than 2 points are below flat or all boosts are about 0; no fit at all with fewer than 2 points or when the quietest is not below flat. A fit that misses a point by more than 0.3 dB is shown as "closest fit, up to x dB off". Two reachable points are fitted exactly. The Send button of a result scales all filters of each group of the active profile to that gain, sets the curve to Power, the power, and Full at the quietest marker (or its level when the marker has moved), and `fullAtDb = flat - quietest`. The same numbers are shown to type in by hand. A group that is not in the profile is shown by its stored name and skipped. Results saved with a quiet and a loud point load as two points.

## Setup on this PC
- Dawn Pro 2 at 100%, 4.4 mm. Windows cannot see the DAC's own volume. Keep Windows low (about 16%): full volume would be dangerously loud.
- The same fixed filters must not also be active on the Dawn.
- Leave `C:\Program Files\EqualizerAPO\config\peace.txt` empty while using this player, or the EQ doubles.

## Data
- `data/kasier.csv`: Tanchjim Kasier on a B&K 5128. The absolute level is arbitrary; only the shape is used.
- `data/targets/iem-df-tilt-0.4-bass-8.txt`: Headphones.com IEM diffuse field, -0.4 dB/octave tilt, +8 dB bass (default target)
- `data/targets/iem-df.txt`: the same without tilt or bass
- `data/airpods-pro-3/NN_16.csv`: AirPods Pro 3 at that macOS volume step, normalized, so loudness differences are lost
- `data/iso226-2003-reference.js`: ISO 226:2003 tables and formula
