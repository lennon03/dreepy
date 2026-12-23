# Getting started

## 1. Open it and install it

Open [dreepy-inky.vercel.app](https://dreepy-inky.vercel.app) in Chrome or Edge. The first time, **An equalizer that follows your volume** comes up: the volume goes up and down by itself, and the graph shows what changes with it: more bass and treble when quiet, softer upper mids when loud. **Play with sound** plays a short loop along with it. It is an example: nothing there is saved. **Continue** or **Skip** opens the music player. To see it again, open Settings, **Advanced**, **An equalizer that follows your volume**.

![An equalizer that follows your volume](../screenshots/hear.webp)

After that the address shows the home page: press **Open** under **Music player** to play music. If you picked Browser or Whole computer before, this switches back to Dreepy player. Your music is read in the browser and stays on your device.

To install it as an app, press **Install** under **Install app** on the home page, or in the sidebar (or use the install button in the address bar). Other browsers show a note on how to install by hand.

![The album grid](../screenshots/albums.webp)

## 2. Add music

1. Click the books button in the player bar, or open Settings, **Library**.
2. Click **Add Folders** to pick a folder, or **Add Songs** to pick files.
3. Dreepy scans them. Your files are never changed.

![Settings, Library](../screenshots/library.webp)

A browser can forget picked files when the page reloads. If Dreepy says so, pick the folder again.

## 3. Play

Click an album, then a song. Search, playlists, liked songs and the queue are in the sidebar and the right panel.

At the bottom of the sidebar is a picture of what the volume boost adds or takes away at this volume, with one colour and value per group. To show something else there, click it: that opens the choices, under Settings, **Advanced**, **Sidebar visualiser**.

**Theatre mode** fills the screen with the cover, the song and the controls, with the lyrics and the queue beside them or on their own. Open it with the button to the right of the volume, with Alt+T, or with a right click on the song in the player bar. Escape or Back closes it.

## 4. The player volume

The slider in the player bar is the player volume, in %. Without the helper, set your system volume once, to the loudest you would ever want, and use this slider from then on. The more you turn it down, the more bass and treble Dreepy adds. At full volume it adds nothing.

## 5. Say what is loud

Click the **%** next to the volume slider (or open Settings, **Loudness**). It says how loud it is now against your loud, which is 100%. The picture shows what Dreepy adds: the line sinks as you turn down, and bass and treble are held up. Drag it up or down, or use the arrow keys.

![The Volume page](../screenshots/volume.webp)

Press **Set**, turn the slider until the music is loud to you, and press **This is loud**. That is now 100%, with nothing added there; **Undo** puts it back. Keep the system volume where it was when you said it. If you used Dreepy before, your old gain is your loud and nothing sounds different.

**Why this loud** lists each step from the song to your ear: the song, how it is evened out, your loud, the system volume, your volume, and what holds the sound back, if anything does.

Below that, the same page has the headphones' numbers, the **Volume limit** (60% by default: above it the sound is cut), the preamp in dB and your volume markers.

## Profiles

A profile holds what belongs to one pair of headphones (or speakers): the equalizer, the volume boost with its amount and switches, the headphones with their curves, markers and volume limit, and your loud. Pick one at **Listening on**, on the Sound page and on the Volume, Volume boost and Equalizer pages. All of it changes together.

The same list has:

- **Add…**: a new profile with the built-in sound and unknown headphones.
- **Duplicate**: a copy of the one in use.
- **Rename…** and **Remove…**. The first profile, **Roughly AirPods Pro 3**, stays: its headphones and levels are yours to change, and a change to its equalizer or boost groups is saved in a copy.

What you change goes into the profile in use, imported curves and EQ files too. **All effects**, **Spatial audio**, convolution and the player volume are the same for every profile. Switching may lower the player volume, so that the sound does not jump; switching back restores it.

If you used Dreepy before, your EQ profile and gear profile in use are now one profile and sound as before. Each other EQ profile got the headphones you were using, and each other gear profile the sound you were using.

## Next

By default Dreepy only changes the music you play in it. To change other tabs or the whole computer, see [Where it works](modes.md). Settings (the gear button in the player bar) opens one page, **Sound**:

- On the left, the graph, **Boost** and its switch, and **Hold for original**: hold it (mouse, finger, Space or Enter) to hear the music without the boost, the equalizer and the convolution. It is there with the music player, not for Browser or Whole computer. Under it, the [Magic finder](volume-boost.md#magic-finder).
- On the right, where Dreepy works, what you listen on, **Loudness**, **Set by ear**, **Equalizer** (each filter has a switch here; the rest is under **Full equalizer**), **Spatial audio**, **Library**, and **Advanced** with everything else.

![Settings, Sound](../screenshots/sound.webp)
