<div align="center">

<img src="web/icon.svg" width="96" alt="">

# Dreepy

**A music player that still sounds full when you turn it down.**

[Open the web version](https://dreepy-inky.vercel.app) · [Guide in the app](https://dreepy-inky.vercel.app/docs) · [Guide on GitHub](docs/guide/README.md) · [Extension and helper downloads](https://github.com/lennon03/dreepy/releases/latest)

</div>

> [!IMPORTANT]
> **Native apps are under way and replace the old "no desktop app" rule: see [docs/next/NATIVE.md](docs/next/NATIVE.md).** The web version below stays until both apps are finished.

## Native apps (in progress)

### Desktop

A patch on [Hummingbird](https://github.com/hummingbird-player/hummingbird), in [`desktop/`](desktop/). Pictures from Linux, with made-up music.

![Desktop: albums](desktop/screenshots/player-album-grid.png)

| Lyrics and queue | Equalizer |
|---|---|
| ![Desktop: lyrics and queue](desktop/screenshots/player-lyrics.png) | ![Desktop: Dreepy equalizer settings](desktop/screenshots/desktop-equalizer.png) |

### Android

A Kotlin app, in [`android/`](android/). Made-up music.

| Albums | Now playing | Lyrics | Sound |
|---|---|---|---|
| <img src="android/screenshots/albums.png" width="200" alt="Android: albums"> | <img src="android/screenshots/now-playing.png" width="200" alt="Android: now playing"> | <img src="android/screenshots/lyrics.png" width="200" alt="Android: lyrics"> | <img src="android/screenshots/sound.png" width="200" alt="Android: sound settings"> |

## Web version

![The album grid](docs/screenshots/albums.webp)

Quiet music sounds thin, because ears hear less bass and treble at low volume. Dreepy follows your volume and gently raises both as you turn down, much like AirPods do. At full volume it adds nothing.

## What it does

- **Your own music files.** Pick your folders and browse by album, artist or track, with search, playlists, liked songs and a queue. Files stay on your device.
- **A boost that follows the volume.** See the boost at any volume, in %, and change how much is added and when. [Volume boost](docs/guide/volume-boost.md)
- **Set by ear.** Tune the sound at a few volumes you choose, and Dreepy works out the curve between them. [Set by ear](docs/guide/set-by-ear.md)
- **A parametric EQ**, with import and export in the Equalizer APO format, and profiles for your gear.
- **Atmos songs.** Songs with spatial audio (E-AC-3 JOC) play too, in a headphones mix or in stereo (experimental). [Spatial audio](docs/guide/spatial-audio.md)
- **Even loudness.** Every song plays at the same loudness, and your files are never changed.
- **One choice of place**: the player, the browser or the whole computer.

## Where it works

Settings changes it. [All the details](docs/guide/modes.md)

| Place | What it changes | What it needs |
|---|---|---|
| Dreepy player | The music files you play in Dreepy | Nothing to install |
| Browser | Browser tabs such as YouTube | Extension |
| Whole computer | Everything the computer plays | Helper and Equalizer APO (Linux: EasyEffects) |

With the helper connected, the boost follows your system volume. Without it, it follows Dreepy's own slider.

## Start in 3 steps

1. Open [dreepy-inky.vercel.app](https://dreepy-inky.vercel.app) in Chrome or Edge. Press **Set up Dreepy**, or **Open the player** to just play music. The guide is also in the app, at [/docs](https://dreepy-inky.vercel.app/docs).
2. Add music: the books button in the player bar, Add Folders.
3. Play a song and use the player volume. Details: [Getting started](docs/guide/getting-started.md).

## Extension and helper

| Addition | What it does | Get it |
|---|---|---|
| [Browser extension](docs/guide/extension.md) | Puts your profile and EQ on other tabs, such as YouTube | `dreepy-extension-<version>.zip` from the [latest release](https://github.com/lennon03/dreepy/releases/latest): unpack, then Load unpacked on `chrome://extensions` |
| [Helper](docs/guide/helper.md) | Reads your system volume, so the boost follows it. With [Equalizer APO](https://sourceforge.net/projects/equalizerapo/) (Windows) or EasyEffects (Linux) it puts your EQ and volume boost on everything the computer plays | From the same place: `DreepyHelper.exe` (Windows, open it once), `DreepyHelper-linux-x64` / `-arm64`, or `DreepyHelper-macos-arm64` / `-x64` (`chmod +x`, then run it) |

On Windows and Linux the helper can also play the player's songs [bit-perfect](docs/guide/bit-perfect.md): straight to your DAC in exclusive mode, using Hummingbird's output code.

With the helper and Equalizer APO, Whole computer has two choices: "Measure and even out", or "Already evened out" for music with ReplayGain. While it is on, the extension does not apply its own EQ again.

**Linux (untested on a real Linux PC):** the same works through [EasyEffects](https://github.com/wwmm/easyeffects) 8.2.8 or newer, with a second Equalizer effect added at the end of its output effects. It needs `parec` or `pw-record`. See [the helper page](docs/guide/helper.md).

More: [troubleshooting](docs/guide/troubleshooting.md).

## Build it yourself

With [Bun](https://bun.sh):

```sh
bun install
bun run build linux macos  # the helper for Linux and macOS, in dist (DreepyHelper-<os>-<arch>)
bun run build:pwa       # the web version, in dist/pwa
bun run build:helper    # dist/DreepyHelper.exe (Windows, needs the C# compiler of Windows)
bun run build:extension # extension/dist
bun run zip:extension   # dist/dreepy-extension-<version>.zip
cd android && ./gradlew :app:assembleDebug   # the Android app (Java 21, ANDROID_HOME, Rust; android/tools/setup-sdk.sh): android/app/build/outputs/apk/debug/app-debug.apk
bun scripts/screenshots.ts   # the guide's screenshots, with invented demo data
```

`dist/pwa` is a static site that any host can serve. For [Vercel](https://vercel.com), import the repository: `vercel.json` sets the build and the output folder. `bun scripts/screenshots.ts --check` runs behaviour checks of the web version (build `build:pwa` and `build:extension` first; it needs Edge or Chrome).

How everything works: [ARCHITECTURE.md](ARCHITECTURE.md). What comes next: [roadmap.txt](roadmap.txt).

## Native apps (in progress)

The desktop app (Hummingbird plus Dreepy) is built with `desktop/build.sh`: see [desktop/README.md](desktop/README.md). The shared audio core is in [core/](core/INTERFACE.md). Plan: [docs/next/NATIVE.md](docs/next/NATIVE.md).

## Credits

The look is based on [Hummingbird](https://github.com/hummingbird-player/hummingbird). All third-party work and licences: [THIRD_PARTY.md](THIRD_PARTY.md).

## Related projects

- [Trace](https://usyless.uk/trace/) by usy.
- [dsp.kamikami.eu](https://dsp.kamikami.eu/)
