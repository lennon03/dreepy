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

The dependencies on `core/` and `sync/` are added by `build.sh` with `cargo add`, so upstream's `Cargo.toml` needs no patch. Upstream's
output and bit-perfect code are unchanged.

## How it behaves

- **The boost follows the player's volume.** While Dreepy is on, it applies the volume itself (before the device stage) and
  upstream's stream stays at full, so a boost cannot clip before the volume turns it down. A volume change is heard after
  the output buffer (about 0.1 to 0.2 s), not at once.
- **The computer's volume is not read.** It is taken to be at 100 %. With exact headphone specs, keep it there.
- **ReplayGain is part of the level math** while Dreepy is on, so upstream applies none of its own. Tags decide the gain;
  upstream's Album and Auto modes pick the album tags.
- **Songs without tags** play with a fixed guess the first time and are measured in the background for the next
  (`dreepy-measured.json` in the player's data folder). A gain never changes while a song plays.
- **Atmos** (E-AC-3 JOC in `.m4a` / `.mp4`): upstream's Symphonia reads the file, upstream OpenJOC (unpatched) decodes it.
  A binaural choice whose head model is not downloaded plays in stereo.
- **Bit-perfect** status is off whenever Dreepy changes samples. With Dreepy switched off nothing is touched.
- Settings are in `dreepy.json` in the player's data folder. Export files of the web version can be imported.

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
