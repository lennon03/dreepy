<div align="center">

<img src="web/icon.svg" width="96" alt="">

# Dreepy

**A local music player that still sounds full when you turn it down.**

[Open the web version](https://dreepy-inky.vercel.app) · [Downloads](https://github.com/lennon03/dreepy/releases/latest)

</div>

![The album grid](docs/screenshots/albums.webp)

Quiet music sounds thin, because ears hear less bass and treble at low volume. Dreepy follows your volume and gently raises both as you turn down, much like AirPods do. At full listening volume it adds nothing.

![The equalizer, with the curve at a low volume in blue](docs/screenshots/equalizer.png)

## What it does

- **Your own music files.** Point it at your folders and browse by album, artist or track, with search, playlists, liked songs and a queue.
- **An equalizer that follows the volume.** See the curve at any volume, and change how much is added and when.
- **Set by ear.** Tune the sound at a few volumes you choose, and Dreepy works out the curve between them.
- **A full parametric EQ**, with import and export in the Equalizer APO format.
- **Profiles for your gear**: in-ears, headphones or speakers.
- **Even loudness.** Every song plays at the same loudness, and your files are never changed.
- **Updates itself.** Follow the releases, or the latest commit if you want everything first.

## Start

**Open [dreepy-inky.vercel.app](https://dreepy-inky.vercel.app) in Chrome or Edge** and install it from the address bar if you like. It plays files you pick, which stay on your device. Two small additions complete it:

| Addition | What it does | Get it |
|---|---|---|
| Volume helper (Windows) | Lets Dreepy read your system volume, so the boost follows it. A 64 KB tray program | `DreepyHelper.exe` from the [latest release](https://github.com/lennon03/dreepy/releases/latest): open it once |
| Browser extension | Puts your profile and EQ on other tabs, such as YouTube | `dreepy-extension-<version>.zip` from the same place: unpack, then Load unpacked on `chrome://extensions` |

Both are set up under Settings, Mode (the web version; the desktop app keeps Settings, All system sound).

With the helper and [Equalizer APO](https://sourceforge.net/projects/equalizerapo/) (Windows) Settings, Mode (web version) or All system sound (desktop app) puts your gain, EQ and volume boost on everything the computer plays, in the web version and the desktop app. Choose "Measure and even out" or "Already evened out" for music with ReplayGain. While it is on, the player and the extension do not apply their own EQ again.

On Linux the same works through [EasyEffects](https://github.com/wwmm/easyeffects) 8.2.8 or newer: add a second Equalizer effect at the end of its output effects (Dreepy controls only that one), and the Dreepy app starts its helper when you turn it on. It needs `parec` or `pw-record`.

## Desktop app

Get the file for your system from the [latest release](https://github.com/lennon03/dreepy/releases/latest). There is no installer: keep it in a folder you can write to, so it can update itself.

| System | File |
|---|---|
| Windows | `Dreepy.exe` |
| Linux | `Dreepy-x86_64.AppImage`, or `Dreepy-aarch64.AppImage` for ARM |
| macOS | `Dreepy-macos-arm64` for Apple silicon, `Dreepy-macos-x64` for Intel |

Dreepy opens in its own window using Edge, Chrome, Chromium or Brave, or else in your default browser.

**Linux:** make the file executable, then run it.

```sh
chmod +x Dreepy-x86_64.AppImage
./Dreepy-x86_64.AppImage
```

**macOS:** the app is not signed, so also remove the download block.

```sh
chmod +x Dreepy-macos-arm64
xattr -d com.apple.quarantine Dreepy-macos-arm64
./Dreepy-macos-arm64
```

**Windows:** the app is not signed, so SmartScreen may warn you the first time.

Dreepy is young. It is used on Windows; the Linux and macOS versions have had little testing.

## Build it yourself

With [Bun](https://bun.sh):

```sh
bun install
bun run build
```

The app is then in `dist`. How everything works, and what comes next: [roadmap.txt](roadmap.txt).

### The web version

The main version: an installable web app (PWA) with no server.

```sh
bun run build:pwa
```

The site is then in `dist/pwa`; any static host can serve it. To put it on [Vercel](https://vercel.com), import the repository: `vercel.json` already sets the build (`bun run build:pwa`) and the output folder. Or, with the Vercel CLI, run `vercel` in the repository.

The web version reads music with the folder picker of Chrome and Edge, which can remember a folder, or a plain file picker elsewhere. Without the volume helper the page cannot see your system volume: set it once and leave it. It never sees your DAC or amp volume.

## Credits

The look is based on [Hummingbird](https://github.com/hummingbird-player/hummingbird). All third-party work and licences: [THIRD_PARTY.md](THIRD_PARTY.md).

## Related projects

- [Trace](https://usyless.uk/trace/) by usy.
- [dsp.kamikami.eu](https://dsp.kamikami.eu/)
