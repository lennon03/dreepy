# The helper and Whole computer

The helper is a small Windows tray program, `DreepyHelper.exe` (about 64 KB). A web page cannot read your system volume or change what other programs play, so the helper does it for Dreepy. It is needed for **Music + browser tabs** (it reads the system volume) and **Whole computer** (it also needs Equalizer APO).

## Install the helper (Windows)

1. Download `DreepyHelper.exe` from the [latest release](https://github.com/lennon03/dreepy/releases/latest).
2. Open it. The program is not signed, so SmartScreen may warn you: choose **More info**, then **Run anyway**.
3. It asks "Install Dreepy Helper for this user?" Yes installs it and starts it with Windows, No installs only, Cancel does nothing. It installs to `%LOCALAPPDATA%\Dreepy`.
4. Open the web version. In Settings, **Mode**, the Helper row should say "Helper running". If it says "not connected", click **Start** or **Connect**. Your browser may ask to allow local network access: allow it.

The tray menu has **Start with Windows**, **All system sound**, **Uninstall** and **Quit**. The helper only listens on your own computer (`127.0.0.1`, port 4478), and only Dreepy's pages and extension may talk to it.

![Settings, Mode, with the helper running](../screenshots/mode-tabs.webp)

## Whole computer with Equalizer APO

Whole computer puts your gain, EQ and volume boost on everything the computer plays.

1. Install [Equalizer APO](https://sourceforge.net/projects/equalizerapo/).
2. In its Configurator, enable it for your output device (the Device Selector). If it is not on your device, Dreepy says so: open its Device Selector and tick the device.
3. In Dreepy, choose **Whole computer** in the mode menu.

Dreepy writes only these things, and only after you turn Whole computer on:

- `dreepy.txt` in Equalizer APO's config folder: the EQ Dreepy applies, rewritten as your volume changes.
- One line, `Include: dreepy.txt`, added at the top of `config.txt` there.
- A backup of `config.txt` before the first change, `config-before-dreepy.txt`. It is made once and never overwritten.

The EQ goes flat (nothing applied) when the helper starts or quits, when you turn Whole computer off, and when Windows ends your session. The line and the file are removed when you choose **Uninstall** in the tray menu. If another program keeps removing the line, the helper says so.

![Settings, Mode, Whole computer](../screenshots/mode-computer.webp)

### Measure and even out, or Already evened out

| Choice | What Dreepy does | Use it for |
|---|---|---|
| Measure and even out | Listens to the sound, measures how loud it is and brings it to your level. There is an **EQ and volume boost** switch, and it shows the loudness now and the correction | Anything: videos, games, music without ReplayGain |
| Already evened out | Does not measure. It only applies your EQ and follows the volume | Sound that is already at an even loudness, such as music with ReplayGain or loudness normalization |

![Already evened out](../screenshots/mode-computer-even.webp)

The page also shows the gain applied and the loudest peak. A line in red says what is wrong, for example "Equalizer APO is not turned on for your current output device".

## Turn it off or remove it

- Choose another mode: Whole computer is turned off at the helper first, and the EQ goes flat.
- Tray menu, **Quit**: the sound goes flat until the helper runs again.
- Tray menu, **Uninstall**: removes the helper, and Dreepy's line and file from Equalizer APO.

## Linux (untested)

Linux support exists in the code, but it has not been tried on a real Linux PC.

- It works through [EasyEffects](https://github.com/wwmm/easyeffects) 8.2.8 or newer.
- Add a second **Equalizer** effect at the end of its output effects. Dreepy controls only the last Equalizer, and only when there are two or more.
- It needs `parec` or `pw-record` to listen to the sound.
- The helper is the Dreepy desktop app started with `--volume-helper`. The desktop app starts it itself when you turn Whole computer on.
- Volume reading and setting is the same kind of helper. macOS has a volume reader only: no Whole computer.
