# Dreepy for desktop

[Hummingbird](https://github.com/hummingbird-player/hummingbird) plus our patch. Upstream's source is not in this repository:
`upstream.env` pins a commit, `build.sh` fetches it, applies `patches/` and adds `src/` (as `src/dreepy/`) and `../core`.

## Build

Needs git, the **latest** stable Rust (the pinned upstream does not build with 1.97; 1.100 does) and Hummingbird's build
dependencies (its `docs/building.md`; on Debian or Ubuntu: `libasound2-dev pkg-config libxkbcommon-dev
libxkbcommon-x11-dev libx11-xcb-dev build-essential libfontconfig1-dev libpipewire-0.3-dev libspa-0.2-dev libdbus-1-dev
clang cmake libssl-dev libwayland-dev`). On Windows run the scripts from Git Bash.

```sh
desktop/build.sh --release     # the player is desktop/.upstream/target/release/hummingbird
desktop/build.sh --test        # upstream's tests and ours
```

Edit `desktop/src`, never the copy in `desktop/.upstream` (the next build overwrites it).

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

The dependency on `core/` is added by `build.sh` with `cargo add`, so upstream's `Cargo.toml` needs no patch. Upstream's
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

## Not done

- The experimental loudness lab (it is in the core; playback does not drive it).
- A level over more than two channels is computed as for stereo except for the headroom of the downmix.
- Built and tested on Linux only, with upstream's dummy device. Windows and macOS builds, and any real audio hardware,
  are untested.
