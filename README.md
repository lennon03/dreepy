<div align="center">

<img src="web/icon.svg" width="96" alt="">

# Dreepy

**A music player that still sounds full when you turn it down.**

[Open the web version](https://dreepy-inky.vercel.app) · [Guide](docs/guide/README.md) · [Downloads](https://github.com/lennon03/dreepy/releases/latest)

</div>

> [!IMPORTANT]
> **THE DESKTOP APP IS LEGACY AND DISCONTINUED. DO NOT BUILD NEW FEATURES FOR IT.**
> **THE CURRENT SETUP IS: THE PWA (WEB VERSION) + THE CHROME EXTENSION + THE HELPER.**
> **AGENTS AND CONTRIBUTORS: TARGET THE PWA, THE EXTENSION AND THE HELPER ONLY.**

![The album grid](docs/screenshots/albums.webp)

Quiet music sounds thin, because ears hear less bass and treble at low volume. Dreepy follows your volume and gently raises both as you turn down, much like AirPods do. At full volume it adds nothing.

## What it does

- **Your own music files.** Pick your folders and browse by album, artist or track, with search, playlists, liked songs and a queue. Files stay on your device.
- **A boost that follows the volume.** See the boost at any volume, in %, and change how much is added and when. [Volume boost](docs/guide/volume-boost.md)
- **Set by ear.** Tune the sound at a few volumes you choose, and Dreepy works out the curve between them. [Set by ear](docs/guide/set-by-ear.md)
- **A parametric EQ**, with import and export in the Equalizer APO format, and profiles for your gear.
- **Atmos songs.** Songs with spatial audio (E-AC-3 JOC) play too, in a headphones mix or in stereo (experimental). [Spatial audio](docs/guide/spatial-audio.md)
- **Even loudness.** Every song plays at the same loudness, and your files are never changed.
- **One mode menu** to also change browser tabs or the whole computer.

## The four modes

The Mode button is at the bottom left. [All the details](docs/guide/modes.md)

| Mode | What it changes | Which volume it follows | What it needs |
|---|---|---|---|
| Music | Only the music you play in Dreepy | The player's slider | Nothing to install |
| Music + browser tabs | Dreepy and your browser tabs | The system volume | Extension and helper |
| Web volume | Browser tabs, with a volume you set in Dreepy or the extension | The web volume (system volume ignored) | Extension |
| Whole computer | Everything the computer plays | The system volume | Helper and Equalizer APO |

A mode that lacks something is greyed out and has a Set up button.

## Start in 3 steps

1. Open [dreepy-inky.vercel.app](https://dreepy-inky.vercel.app) in Chrome or Edge. Install it from the address bar or the sidebar if you like.
2. Add music: Settings, Library, Add Folders.
3. Play a song and use the player volume. Details: [Getting started](docs/guide/getting-started.md).

## Extension and helper

| Addition | What it does | Get it |
|---|---|---|
| [Browser extension](docs/guide/extension.md) | Puts your profile and EQ on other tabs, such as YouTube | `dreepy-extension-<version>.zip` from the [latest release](https://github.com/lennon03/dreepy/releases/latest): unpack, then Load unpacked on `chrome://extensions` |
| [Helper](docs/guide/helper.md) (Windows) | Reads your system volume, so the boost follows it. With [Equalizer APO](https://sourceforge.net/projects/equalizerapo/) it puts your gain and EQ on everything the computer plays | `DreepyHelper.exe` from the same place: open it once |

With the helper and Equalizer APO, Whole computer has two choices: "Measure and even out", or "Already evened out" for music with ReplayGain. While it is on, the player and the extension do not apply their own EQ again.

**Linux (untested on a real Linux PC):** the same works through [EasyEffects](https://github.com/wwmm/easyeffects) 8.2.8 or newer, with a second Equalizer effect added at the end of its output effects. It needs `parec` or `pw-record`. See [the helper page](docs/guide/helper.md).

More: [troubleshooting](docs/guide/troubleshooting.md).

## Desktop app (legacy)

**LEGACY: NO LONGER DEVELOPED. USE THE WEB VERSION WITH THE EXTENSION AND HELPER INSTEAD.**

The same player in its own window, with a small server on your computer. Get the file from the [latest release](https://github.com/lennon03/dreepy/releases/latest). There is no installer: keep it in a folder you can write to, so it can update itself.

| System | File |
|---|---|
| Windows | `Dreepy.exe` |
| Linux | `Dreepy-x86_64.AppImage`, or `Dreepy-aarch64.AppImage` for ARM |
| macOS | `Dreepy-macos-arm64` for Apple silicon, `Dreepy-macos-x64` for Intel |

It opens in its own window using Edge, Chrome, Chromium or Brave, or else in your default browser. On Linux, `chmod +x` the file and run it. On macOS the app is not signed: `chmod +x` it and run `xattr -d com.apple.quarantine <file>` first. On Windows, SmartScreen may warn you the first time. It is used on Windows; the Linux and macOS versions have had little testing.

## Build it yourself

With [Bun](https://bun.sh):

```sh
bun install
bun run build           # the desktop app, in dist
bun run build:pwa       # the web version, in dist/pwa
bun run build:helper    # dist/DreepyHelper.exe (Windows)
bun run build:extension # extension/dist
bun run zip:extension   # dist/dreepy-extension-<version>.zip
bun scripts/screenshots.ts   # the guide's screenshots, with invented demo data
```

`dist/pwa` is a static site that any host can serve. For [Vercel](https://vercel.com), import the repository: `vercel.json` sets the build and the output folder. `bun scripts/screenshots.ts --check` runs behaviour checks of the web version (build `build:pwa` and `build:extension` first; it needs Edge or Chrome).

How everything works: [ARCHITECTURE.md](ARCHITECTURE.md). What comes next: [roadmap.txt](roadmap.txt).

## Credits

The look is based on [Hummingbird](https://github.com/hummingbird-player/hummingbird). All third-party work and licences: [THIRD_PARTY.md](THIRD_PARTY.md).

## Related projects

- [Trace](https://usyless.uk/trace/) by usy.
- [dsp.kamikami.eu](https://dsp.kamikami.eu/)
