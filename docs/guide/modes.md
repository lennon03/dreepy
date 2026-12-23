# Where it works

Dreepy can improve the sound in three places. You pick one at the top of Settings (on a phone, under the graph), or, while you are in the music player, with the button at its bottom left.

![The menu in the player](../screenshots/place-menu-ready.webp)

| Place | What it changes | What it needs |
|---|---|---|
| Dreepy player | The music files you play in Dreepy | Nothing to install |
| Browser | Browser tabs such as YouTube | The [extension](extension.md) |
| Whole computer | Everything the computer plays | The [helper](helper.md) and Equalizer APO (Linux: EasyEffects) |

If a place lacks something, picking it shows the missing part on the Sound page, with its download and the steps, and Dreepy stays where it was. It moves there by itself once everything is there. Settings, **Loudness**, **Helper** shows the helper; what works where is under **Advanced**, **About**. If a part goes away later (you quit the helper, say), the Sound page says so.

![The Sound page, a part missing](../screenshots/sound-need.webp)

## The music player

The music player is there only while the place is **Dreepy player**. In **Browser** and **Whole computer** Dreepy shows the sound settings instead: no library, queue, lyrics, visualiser or play bar. A song that plays is paused.

Press **Music player** (in the settings, or **Open** under Music player on the home page) to go back. That switches the place to Dreepy player at once. Your library, queue, position and settings are as you left them.

Set by ear, spatial audio and the loudness lab need the music player. Where you meet one of them in another place, it says so and has a button that takes you there.

## Which volume the boost follows

You do not have to choose. If the helper is connected, the boost follows your **system volume**, so your volume keys work as always. If it is not, the boost follows Dreepy's own slider: the one in the music player, or the **Volume** slider in the extension for browser tabs. Then set the system volume once to the loudest you would want, and leave it there.

To keep Dreepy's own slider while the helper runs, switch off **Follow system volume** (Settings, **Loudness**). Whole computer always follows the system volume.

## Which effects work where

| Effect | Player | Browser | Whole computer |
|---|---|---|---|
| Volume boost, equalizer, even loudness | Yes | Yes | Yes |
| Room file | Yes | No | Yes |
| Spatial audio | Yes | No | No |

## Exact gear

The exact numbers of your gear (Loudness, under Headphones) only count while the system volume is followed. Without it, Dreepy estimates how loud it is. It gives your exact numbers back when the system volume is followed again.

## Nothing is applied twice

While Whole computer is on, the extension does not apply its own effects. The helper does it once, for everything. Leaving Whole computer turns it off at the helper first.
