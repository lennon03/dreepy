# The helper and Whole computer

The helper is a small program that runs on your computer: on Windows a tray program, `DreepyHelper.exe` (about 64 KB), and on Linux and macOS a command-line program, `DreepyHelper-<os>-<arch>`. A web page cannot read your system volume or change what other programs play, so the helper does it for Dreepy. With it, the boost follows your system volume. It is needed for **Whole computer**, together with Equalizer APO.

## Install the helper (Windows)

1. Download `DreepyHelper.exe` from the [latest release](https://github.com/lennon03/dreepy/releases/latest).
2. Open it. The program is not signed, so SmartScreen may warn you: choose **More info**, then **Run anyway**.
3. It asks "Install Dreepy Helper for this user?" Yes installs it and starts it with Windows, No installs only, Cancel does nothing. It installs to `%LOCALAPPDATA%\Dreepy`.
4. Open the web version. Under Settings, **Advanced**, **Where it works**, the Dreepy helper should say "Connected". If not, press **Connect**. Your browser may ask to allow local network access: allow it.

The tray menu has **Start with Windows**, **All system sound**, **Uninstall** and **Quit**. The helper only listens on your own computer (`127.0.0.1`, port 4478), and only Dreepy's pages and extension may talk to it.

![Where it works, with the helper connected](../screenshots/where-tabs.webp)

## Whole computer with Equalizer APO

Whole computer puts your loud, EQ and volume boost on everything the computer plays.

1. Install [Equalizer APO](https://sourceforge.net/projects/equalizerapo/).
2. In its Configurator, enable it for your output device (the Device Selector). If it is not on your device, Dreepy says so: open its Device Selector and tick the device.
3. In Dreepy, choose **Whole computer** in the setup or at the top of Settings, and turn it on.

Dreepy writes only these things, and only after you turn Whole computer on:

- `dreepy.txt` in Equalizer APO's config folder: the EQ Dreepy applies, rewritten as your volume changes.
- One line, `Include: dreepy.txt`, added at the top of `config.txt` there.
- A backup of `config.txt` before the first change, `config-before-dreepy.txt`. It is made once and never overwritten.

To see exactly what is sent, open **Settings → Advanced → Visualiser, export and lab → Equalizer APO** (or **EasyEffects**): the pregain and what it is made of, every filter, and the files or commands themselves.

The EQ goes flat (nothing applied) when the helper starts or quits, when you turn Whole computer off, and when Windows ends your session. The line and the file are removed when you choose **Uninstall** in the tray menu. If another program keeps removing the line, the helper says so.

![Where it works, Whole computer](../screenshots/where-computer.webp)

### Measure and even out, or Already evened out

| Choice | What Dreepy does | Use it for |
|---|---|---|
| Measure and even out | Listens to the sound, measures how loud it is and brings it to your level. There is an **EQ and volume boost** switch, and it shows the loudness now and the correction | Anything: videos, games, music without ReplayGain |
| Already evened out | Does not measure. It only applies your EQ and follows the volume | Sound that is already at an even loudness, such as music with ReplayGain or loudness normalization |

![Already evened out](../screenshots/where-computer-even.webp)

The page also shows the gain applied and the loudest peak. A line in red says what is wrong, for example "Equalizer APO is not turned on for your current output device".

## Turn it off or remove it

- Choose another place: Whole computer is turned off at the helper first, and the EQ goes flat.
- Tray menu, **Quit**: the sound goes flat until the helper runs again.
- Tray menu, **Uninstall**: removes the helper, and Dreepy's line and file from Equalizer APO.

## Linux and macOS

Download the file for your system from the [latest release](https://github.com/lennon03/dreepy/releases/latest): `DreepyHelper-linux-x64` or `DreepyHelper-linux-arm64`, `DreepyHelper-macos-arm64` (Apple silicon) or `DreepyHelper-macos-x64` (Intel). Run `chmod +x` on it, then start it in a terminal. On macOS it is not signed: run `xattr -d com.apple.quarantine <file>` first. It keeps running until you close it; `--allow-origin=<origin>` lets another page talk to it (see [the extension notes](../../extension/README.md) for starting it at login). Linux support has not been tried on a real Linux PC; macOS has a volume reader only, no Whole computer.

- It works through [EasyEffects](https://github.com/wwmm/easyeffects) 8.2.8 or newer.
- Add a second **Equalizer** effect at the end of its output effects. Dreepy controls only the last Equalizer, and only when there are two or more. Leave it empty: one with your own settings is not taken over.
- It needs `parec` or `pw-record` to listen to the sound.
- Start the Linux helper yourself (see above) before you choose Whole computer.
