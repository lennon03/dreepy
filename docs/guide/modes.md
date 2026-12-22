# Where it works

Dreepy can improve the sound in three places. You pick one in the [setup](https://dreepy-inky.vercel.app/start), later under Settings, **Where it works**, or with the button at the bottom left of the player.

![The menu in the player](../screenshots/place-menu-ready.webp)

| Place | What it changes | What it needs |
|---|---|---|
| Dreepy player | The music files you play in Dreepy | Nothing to install |
| Browser | Browser tabs such as YouTube, and the Dreepy player | The [extension](extension.md) |
| Whole computer | Everything the computer plays | The [helper](helper.md) and Equalizer APO (Linux: EasyEffects) |

If a place lacks something, picking it opens **Where it works**, which lists the missing part with the steps to get it. Each part turns green by itself once it is there. If a part goes away later (you quit the helper, say), the button in the player shows a red dot.

![A part is missing](../screenshots/where-missing.webp)

## Which volume the boost follows

You do not have to choose. If the helper is connected, the boost follows your **system volume**, so your volume keys work as always. If it is not, the boost follows Dreepy's own slider: the one in the player, or the **Volume** slider in the extension for browser tabs. Then set the system volume once to the loudest you would want, and leave it there.

To keep Dreepy's own slider while the helper runs, switch off **Follow the system volume**. Whole computer always follows the system volume.

## Which effects work where

| Effect | Player | Browser | Whole computer |
|---|---|---|---|
| Volume boost, equalizer, even loudness | Yes | Yes | Yes |
| Convolution | Yes | No | Yes |
| Spatial audio | Yes | No | No |

## Exact gear

The exact numbers of your gear (Headphones & volume) only count while the system volume is followed. Without it, Dreepy estimates how loud it is. It gives your exact numbers back when the system volume is followed again.

## Nothing is applied twice

While Whole computer is on, the player and the extension do not apply their own effects. The helper does it once, for everything. Leaving Whole computer turns it off at the helper first.
