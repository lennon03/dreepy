# The browser extension

The extension puts your Dreepy profile and EQ on other tabs, such as YouTube. It works in Chrome and Edge (version 116 or newer). It is needed for the modes Music + browser tabs and Web volume.

## Install

1. Download `dreepy-extension-<version>.zip` from the [latest release](https://github.com/lennon03/dreepy/releases/latest).
2. Unpack it into a folder you keep.
3. Open `chrome://extensions` (Edge: `edge://extensions`), turn on **Developer mode**, click **Load unpacked** and choose the folder.
4. Open Dreepy's web version once, so it can send your profile and settings to the extension.

To update, unpack the new zip over the old folder and reload the extension on the extensions page. Settings, Mode says "update it" when the extension is too old for the web volume.

![Settings, Mode, with the extension installed](../screenshots/mode-tabs.webp)

## Turn it on for a tab

Open a tab that plays sound, click the Dreepy icon, and switch **On this tab**. Switch it off in the popup, or close the tab, to stop. The extension captures the tab and plays it back through Dreepy's chain, so the tab's own volume still counts.

## The popup

| Row | What it shows |
|---|---|
| Profile | The active profile. Without one, open the web version once to sync yours |
| Mode | The mode you picked in the web version |
| Web volume | A slider in %. Shown in Web volume mode, and when no system volume can be read |
| Track loudness, Correction | What live correction measures and applies |
| Live correction | A switch (also in Settings, Mode) |
| System volume | Read by the helper, with a **Start** button. Hidden when the tab follows the web volume |
| Details | The value the tab uses, the last 10 seconds, the limiter |

**Settings** opens Settings, Mode in the web version. If Whole computer is on, the popup says the tab is not changed again.

![The popup in Web volume mode](../screenshots/popup-web.webp)
![The popup with the system volume from the helper](../screenshots/popup-system.webp)

## Web volume

In Web volume mode the tabs follow a volume you set in Dreepy (Settings, Mode, or the mode menu) or in the popup, and the system volume is ignored. It is the same % scale as the player's slider. The web volume is also used when the helper is not running, since the system volume cannot be read then.

![Settings, Mode, Web volume](../screenshots/mode-web.webp)

## Live correction

Tabs cannot be measured first like your own songs. With live correction on, the extension estimates each track's loudness as it plays and brings it to the level of your own songs.

## Limits

- The EQ is Dreepy's chain without the BRIR convolution and the loudness lab. Sound is stereo.
- A new track is noticed after 1.5 seconds of silence, so gapless albums and crossfades count as one track. A site's own volume slider acts before the capture and looks like a louder or quieter track.
- Chrome may close the capture of a tab that has been paused for a long time. Switch it on again.
- The extension follows the default output device of the browser.
- Not signed or in the Web Store: it is loaded unpacked.
