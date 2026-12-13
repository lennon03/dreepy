<div align="center">

<img src="web/icon.svg" width="96" alt="">

# Dreepy

**A local music player that still sounds full when you turn it down.**

[Download](https://github.com/lennon03/dreepy/releases/latest) for Windows, Linux and macOS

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

## Install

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

**macOS:** a downloaded file is not executable, and the app is not signed, so macOS blocks it until you do the following. Run these in Terminal, in the folder that holds the file. Use `Dreepy-macos-x64` on Intel Macs. Do not double-click the file: it is a command-line program and will open as text.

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

## Credits

The look is based on [Hummingbird](https://github.com/hummingbird-player/hummingbird). All third-party work and licences: [THIRD_PARTY.md](THIRD_PARTY.md).
