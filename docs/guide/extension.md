# The browser extension

The extension puts your Dreepy profile and EQ on other tabs, such as YouTube. It works in Chrome and Edge (version 116 or newer). It is needed for **Browser** under [Where it works](modes.md).

## Install

1. In Dreepy, open the setup or Settings, **Advanced**, **Where it works**, choose **Browser** and press **Download the extension**.
2. Unpack it into a folder you keep.
3. Open `chrome://extensions` (Edge: `edge://extensions`), turn on **Developer mode**, click **Load unpacked** and choose the folder.
4. Open Dreepy's web version once, so it can send your profile and settings to the extension.

To update, unpack the new zip over the old folder and reload the extension on the extensions page. **Where it works** says "Needs an update" when it is too old.

![Where it works, everything connected](../screenshots/where-tabs.webp)

## Turn it on for a tab

Open a tab that plays sound, click the Dreepy icon, and turn on the switch. Switch it off in the popup, or close the tab, to stop. The extension captures the tab and plays it back through Dreepy's chain, so the tab's own volume still counts.

## The popup

| Row | What it shows |
|---|---|
| The switch at the top | Dreepy on or off for this tab |
| Volume | A slider in %. The boost follows it. Shown when the system volume is not followed |
| System volume | Shown instead when the helper reads it: the boost follows your volume keys |
| Even loudness | Brings each track to the level of your own songs |
| Profile | The active profile. Open Sound settings once to use yours |
| Details | What was measured and applied, the limiter, and the helper with a **Start** button |

**Sound settings** opens Dreepy. If Whole computer is on, the popup says the tab is already covered.

![The popup with its own volume](../screenshots/popup-web.webp)
![The popup with the system volume from the helper](../screenshots/popup-system.webp)

## The tab volume

Without the helper, or with **Follow the system volume** switched off, tabs have a volume of their own. Set it in the popup or under Settings, Advanced, Where it works. It is the same % scale as the player's slider.

![Where it works, with the tab volume](../screenshots/where-web.webp)

## Even loudness

Tabs cannot be measured first like your own songs. With even loudness on, the extension estimates each track's loudness as it plays and brings it to the level of your own songs.

## Limits

- The EQ is Dreepy's chain without the BRIR convolution and the loudness lab. Sound is stereo.
- A new track is noticed after 1.5 seconds of silence, so gapless albums and crossfades count as one track. A site's own volume slider acts before the capture and looks like a louder or quieter track.
- Chrome may close the capture of a tab that has been paused for a long time. Switch it on again.
- The extension follows the default output device of the browser.
- Not signed or in the Web Store: it is loaded unpacked.
