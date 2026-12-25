# Dreepy for desktop

[Hummingbird](https://github.com/hummingbird-player/hummingbird) plus our patch. Upstream's source is not in this repository:
`upstream.env` pins a commit, `build.sh` fetches it, applies `patches/` and adds `src/` (as `src/dreepy/`), `sync/` and `../core`.

## Build

Needs git, the **latest** stable Rust (the pinned upstream does not build with 1.97; 1.100 does) and Hummingbird's build
dependencies (its `docs/building.md`; on Debian or Ubuntu: `libasound2-dev pkg-config libxkbcommon-dev
libxkbcommon-x11-dev libx11-xcb-dev build-essential libfontconfig1-dev libpipewire-0.3-dev libspa-0.2-dev libdbus-1-dev
clang cmake libssl-dev libwayland-dev`). On Windows run the scripts from Git Bash.

```sh
desktop/build.sh --release     # the player is desktop/.upstream/target/release/hummingbird
desktop/build.sh --test        # upstream's tests and ours
```

Edit `desktop/src` (and `desktop/sync`), never the copy in `desktop/.upstream` (the next build overwrites it).

## Taking an upstream update

`desktop/upstreams.sh update hummingbird` does the following and puts the pin back if a step fails; it also covers OpenJOC and
the Android USB code (`docs/next/UPDATES.md`). By hand:

```sh
desktop/update.sh              # or: desktop/update.sh <commit or tag>
desktop/build.sh --test
```

`update.sh` tries every patch on the new commit, with a 3-way merge when needed. If all apply it moves the pin (and rewrites
the merged patches: check them). If not, it names every patch that fails and changes nothing. The patches only add short
hook lines, so a failing one is a matter of putting the line in its new place.

| Patch | Upstream files | What it adds |
|---|---|---|
| `01-startup` | `main.rs` | our module; `dreepy::init()` before upstream's media providers |
| `02-processing` | `audio_engine.rs` | the processing stage after their equalizer; the output format |
| `03-bit-perfect-status` | `events.rs`, `output_details.rs`, `audio_engine.rs` (in 02) | "Dreepy's processing is on" as a reason |
| `04-volume-replaygain` | `device_controller.rs`, `thread.rs` | the volume, the song (also one with no tags) and its ReplayGain |
| `05-settings-window` | `ui/settings.rs` | the Dreepy page |
| `06-test-access` | `playback.rs`, `playback/tests.rs` | lets our tests use their engine harness |
| `07-sidebar-graph` | `ui/library/sidebar.rs` | the boost picture at the bottom of the sidebar |
| `08-head-tracking` | `audio_engine.rs` | less audio queued ahead while the head is tracked (two questions to ask) |
| `09-phone-link` | `ui/app.rs` | starts the link with the phone once the player is up |
| `10-library-mode` | `device_controller.rs`, `thread.rs`, `cpal.rs` | nothing to an output that is not headphones |
| `11-replaygain-options` | `ui/controls.rs`, `ui/settings/playback.rs` | hides their ReplayGain button and pre-amp while Dreepy is on |
| `12-hummingbird-equalizer` | `dsp/equalizer.rs`, `audio_engine.rs`, `ui/settings.rs`, `ui/global_actions.rs` | their equalizer does nothing and is hidden while Dreepy is on |

The dependencies on `core/` and `sync/` are added by `build.sh` with `cargo add`, so upstream's `Cargo.toml` needs no patch. Upstream's
output and bit-perfect code are unchanged, but for Library mode's silence in the shared output's callback.

## How it behaves

- **Library mode** (Sound, off unless switched on, also works with Dreepy off): music only goes to headphones over
  Bluetooth, a cable or USB (`src/library_mode.rs`). Another output is refused by name, the player pauses and says why;
  nothing is queued to it, and what was already queued is silenced. What the system says decides: its form (headphones and
  headsets pass, speakers, TVs, cars do not), then the socket in use; a USB or Bluetooth device that states neither passes
  unless its name says speaker; anything else is refused. So a USB DAC the system calls a speaker is refused (often so on
  Windows), as are virtual outputs (EasyEffects, combined sinks) and, in exclusive mode on Linux, the built-in socket.
  Linux asks `pw-dump` (PipeWire only; without it everything is refused), macOS `system_profiler`, Windows Core Audio.
  When headphones are pulled out, the sound server may move to the speakers a moment before the change is seen (on Linux
  tens of milliseconds, expected; on Windows and macOS the look is repeated every quarter and whole second plus its own
  time). Tried only with made-up device lists, never on sound hardware.
- **The boost follows the player's volume.** While Dreepy is on, it applies the volume itself (before the device stage) and
  upstream's stream stays at full, so a boost cannot clip before the volume turns it down. A volume change is heard after
  the output buffer (about 0.1 to 0.2 s), not at once.
- **The computer's volume is not read.** It is taken to be at 100 %. With exact headphone specs, keep it there.
- **Dreepy's equalizer stands in for Hummingbird's.** While Dreepy is on theirs does nothing and its settings section is
  hidden ("Open Equalizer" opens Dreepy's tab). Its bands are kept for when Dreepy is off.
- **ReplayGain is part of the level math** while Dreepy is on, so upstream applies none of its own, and its ReplayGain
  button and fallback pre-amp are hidden. Tags decide the gain; the mode saved in upstream's button still says which tags
  (Album and Auto pick the album's, else the track's), so to change that, switch Dreepy off for a moment.
- **ReplayGain into the files** (Tools, off unless switched on): what was measured is written into the songs' own tags
  (`core/src/tagwrite`: FLAC, Ogg Vorbis, Opus with `R128_TRACK_GAIN`, MP3, M4A; track gain and peak, there is no album
  measurement). Tags are only added; a copy beside the file is checked and renamed over it. A file with track gain tags,
  a link, a read-only file or anything unexpected is left as it is. The song that plays waits. Upstream reads
  `R128_TRACK_GAIN` without the 5 dB to -18 LUFS: Dreepy goes by its own `DREEPY_*` tags instead, but with Dreepy off
  such an Opus file plays 5 dB quieter. The phone sync sees a written file as a changed one.
- **Songs without tags** play with a fixed guess the first time and are measured in the background for the next
  (`dreepy-measured.json` in the player's data folder). A gain never changes while a song plays.
- **Atmos** (E-AC-3 JOC in `.m4a` / `.mp4`): upstream's Symphonia reads the file, upstream OpenJOC (unpatched) decodes it.
  A binaural choice whose head model is not downloaded plays in stereo.
- **Bit-perfect** status is off whenever Dreepy changes samples. With Dreepy switched off nothing is touched.
- Settings are in `dreepy.json` in the player's data folder. Export files of the web version can be imported.

## Head tracking with the phone

Settings, Dreepy, Head tracking. The phone's end is the Android app (Settings, Spatial audio, Head tracking with the computer): type the address and code it shows,
put the phone on your head (on the headphones' band, say), look ahead and press "I'm facing straight ahead". Beside the three dials a head wears the phone the way the two choices
above say, and turns as yours does, so a wrong choice is seen at once. Atmos songs
played for headphones then stay where they are when you turn; other songs, and Atmos in stereo, play as always. The protocol
is in `docs/next/SYNC_AND_HEAD.md`; the math and datagrams are `core/src/head.rs`, the client `src/head.rs`, the page
`src/ui/head.rs`.

- **How the sound is turned**: by OpenJOC itself (unpatched). Its pinned version can turn the listener: while a phone is
  connected the decoder is made with that (`Decoder::new_tracked`), renders 5 ms at a time at the head's latest orientation
  and crossfades each change. With no phone the decoder is made as before, so the output is bit for bit what it was.
  OpenJOC can only do this for the KU100 and KEMAR heads when their files are inside the program, so the desktop build
  carries them (feature `head-tracking-builtin`, about 27 MB more). Connecting or disconnecting while such a song plays
  makes a new decoder, with a short break in the sound.
- **Mounting**: which way the screen faces and which way its top points (24 choices; default: screen up, top forward). Turning
  left and right is taken against gravity, so it is right even with a wrong choice or a phone at a slant; the choice (and a
  level head when you press the button) matters for looking up and down and leaning.
- **Losing the phone** (no readings for half a second) eases back to straight ahead. The computer keeps saying hello, so a
  short break heals; the phone's new code after its screen was closed means typing it again.
- **Delay**: a short queue while tracked (40 ms in the device's own queue, about 5 ms before it, where it is otherwise up to
  about 300 ms). The page shows the round trip, plus the sensor's 10 ms, plus the queued audio as measured, plus 20 ms taken
  for the device's buffer and 5 ms of crossfade: about 75 to 80 ms on a good network. This is added up, not measured at the ear.
- **CPU**, one core of a 2.3 GHz Xeon, share of real time, 7.1.4 / 9.1.6: 6-9 % without tracking, 13-25 % tracked with the head
  still, 25-60 % turning all the time (the figures move from run to run on this shared machine). Print it with
  `cargo test --release --manifest-path core/Cargo.toml -- --ignored --nocapture cpu`.

The short queue has not run on a real sound device: if it crackles, the two numbers are at the top of `src/head.rs`.
Screenshot: `screenshots/desktop-head.png` (against `android/tools/head-phone`, under Xvfb).

## 3D view

Settings, Dreepy, 3D view: the song that plays, in the Studio or the Living room, from the room or from above. Drag turns the
room, the wheel comes closer. `core/src/view` draws the pictures on the processor (no shaders, the same code as the Android
app); `src/ui/view.rs` reads the song on a thread of its own (Atmos: 7.1.4 and the objects' positions; anything else: the
first two channels) and shows them. Unlike the web view there is no Ring look, no sound-kind logos, no per-object loudness
or size and no clicking on things.

Tried in a debug build under Xvfb with the dummy audio device, which has no clock: how closely the picture keeps up with the
sound, and the frame rate on a real graphics card, have not been checked.

## Wishlist

Settings, Dreepy, Wishlist (and "Wishlist" at the bottom of the sidebar once switched on). Off by default; while off nothing
is sent anywhere. The Android app's wishlist, here: an artist's releases and songs from Deezer's public catalogue with what
the library has marked, a list of what you wish for, and searches that open in the browser to buy it. Dreepy downloads no
music itself.

- **With the phone**: while linked, the list is the same on both (`docs/next/LINK.md`).
- **Bought music**: choose the folder purchases download to (outside the library). About every 15 seconds, a file there
  whose tags match a wish, unchanged for 20 seconds, is copied into a library folder (`artist/album/file`); the download
  stays and nothing is overwritten. Zip archives are not unpacked.
- **To the phone**: what was wished for and has arrived is sent over the link by itself, once the phone takes songs.

The list is in `dreepy-wishlist.json` in the player's data folder, the covers in `dreepy-covers`.

## Playlists from other players

Settings, Dreepy, Sync, "Import playlists…": M3U and M3U8 files, such as Mornye's exports. Each becomes a playlist (named
after the file) of the songs the library has, found by the end of their path, else by artist and title; one of the same name
gets what it lacks. Songs that are not in the library are counted and left out. A sync then takes the playlists to the phone.

## Sync with the phone

Settings, Dreepy, Sync. The phone's end is the Android app's Sync screen (its server is unchanged): type the address and code
it shows. A sync carries songs, lyrics, covers, playlists and Liked Songs both ways between the phone's folder and one folder
of the library here. It first shows what would happen; conflicts are answered there (keep both is the default). Nothing is
replaced or removed unless a conflict was answered so, and deletions are not carried over. It is the web version's sync
(`web/core/sync`) with compressed copies on top. Screenshots: `screenshots/desktop-sync*.png`.

- **Main library**: this computer (default) or the phone.
- **Compressed copies** (off by default, so sync behaves as the web version's): the other side gets Ogg Opus (48 kHz,
  320 kb/s, 64 to 510 adjustable) of the main side's lossless songs (FLAC, WAV, ALAC). The computer does the encoding,
  whichever side is main. Lossy files, Atmos and songs with more than two channels are copied as they are. So are songs that
  only the other side has, on their way to the main library.
- A copy has the original's tags, cover, lyrics and ReplayGain, plus `DREEPY_LOUDNESS_LUFS`, `DREEPY_PEAK_DB` (measured
  while encoding) and `DREEPY_COPY=<fingerprint of the original>`.
- A lossless song and an `.opus` with the same folder and name and lengths within 2 s are one song, also in playlists, likes
  and conflicts. A copy is never added to the main library, also after its original is gone there.
- Files are written under a temporary name and renamed when whole. Names from the phone are checked before use.

What to know:

- Changing the main file's tags or sound (same name and length) does not make its copy again: delete the copy for that.
- A conflict answered "use this side's" replaces the file with that file as it is, not with a compressed copy (the phone's
  server can replace a file but not delete one).
- Turning compression off replaces no copy and sends no original beside it.
- "Keep both" names the computer's version "(web)", which the phone's app knows as a copy of the same song.

The logic and the network and file parts are in `desktop/sync` (the `dreepy-sync` crate, no user interface), the player's
side in `src/sync.rs` and `src/ui/sync.rs`.

```sh
cargo test --manifest-path desktop/sync/Cargo.toml    # needs a JDK for the tests against the phone's server
```

Tested:

- The web version's planner cases, ported, and cases for pairing and copies.
- Against the phone's real `SyncServer.java` (`android/sync-harness`) over temporary folders, with the phone's library played
  by the test: both directions of "main", a second sync with nothing to do (also with the memory deleted), conflicts with
  every answer, an orphaned copy, a wrong code, a read-only phone and a cancelled sync.
- The Opus files with FFmpeg: the same number of samples as the source at 48 kHz, no offset, and on noise the same error as
  FFmpeg's own libopus at this bitrate.
- The player itself under Xvfb with its dummy audio device, against that server and a scripted phone: compare, a conflict,
  sync, the library reading what arrived, playlists and likes, and a second sync with nothing to do.

Not tested: a real phone (so not the phone app's reading of these `.opus` files or its playlist code), a real Wi-Fi network,
Windows beyond what CI runs, macOS, and large libraries. Nothing was listened to.

## Not done

- The experimental loudness lab (it is in the core; playback does not drive it).
- A level over more than two channels is computed as for stereo except for the headroom of the downmix.
- Developed and tested on Linux with upstream's dummy device; Windows is built and tested by CI
  (`.github/workflows/desktop-windows.yml`). macOS and audio on real hardware are untested.
