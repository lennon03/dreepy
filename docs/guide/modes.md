# Modes

A mode says what Dreepy changes the sound of, and which volume it follows. You pick it with the button at the bottom left of the sidebar (also at the bottom of the Settings list).

![The mode menu](../screenshots/mode-menu-ready.webp)

| Mode | What it changes | Which volume it follows | What it needs |
|---|---|---|---|
| Music | Only the music you play in Dreepy | The player's slider | Nothing to install |
| Music + browser tabs | Dreepy and your browser tabs | Your system volume, read by the helper | The extension and the helper |
| Web volume | Browser tabs like YouTube, and Dreepy | Tabs: a web volume you set in Dreepy or the extension. Dreepy: its own slider. The system volume is ignored: leave it where it is | The extension |
| Whole computer | Everything the computer plays | Your system volume | The helper and Equalizer APO (Linux: EasyEffects) |

The first time, the mode is Music. If the helper has been seen in this browser before, it is Music + browser tabs.

## Greyed modes and Set up

A mode that needs something that is missing is greyed out. It says what is missing, and has a **Set up** button. Clicking the greyed mode or Set up changes nothing: it opens Settings, **Mode**, at the row that needs something.

![A greyed menu](../screenshots/mode-menu.webp)

On that page, a **Setup** list shows the extension, the helper and Equalizer APO. Rows the current mode needs come first, rows it does not need say so. Below it are the settings of the current mode only.

![Settings, Mode, with a missing helper](../screenshots/mode-setup.webp)

If something the current mode needs goes away (you quit the helper, say), the Mode button shows a red dot.

## Which one to pick

- Only listening to your own music: **Music**.
- Your music and videos in the browser, with the volume on your keyboard or in Windows: **Music + browser tabs**.
- Videos in the browser, and you do not want to depend on the system volume (or have no helper): **Web volume**.
- Games, other players, everything: **Whole computer**.

## Exact gear and the system volume

The boost needs the real level at your ear, and that depends on the system volume. Only Music + browser tabs and Whole computer read it. In Music and Web volume your gear specs are treated as estimated. Dreepy remembers which gear profiles it switched, and gives their exact specs back when you return to a mode that reads the system volume. A profile you set to "Don't know" yourself stays so.

## Nothing is applied twice

While Whole computer is on, the player and the extension do not apply their own EQ and gain. The helper does it once, for everything. Leaving Whole computer turns it off at the helper first.

## The web volume

In Web volume mode the menu has a **Web volume** slider (also in Settings, Mode and in the extension's popup). It is in %, like the player's slider, and the extension keeps it.

![The mode menu in Web volume](../screenshots/mode-menu-web.webp)
