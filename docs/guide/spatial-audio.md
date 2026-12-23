# Spatial audio (E-AC-3 JOC)

Some songs come with 3D sound (Dolby Atmos music). They are stored as E-AC-3 with object data, usually in `.m4a` files, and sometimes as bare `.ec3` or `.eac3` files. Browsers cannot play them, so Dreepy decodes them itself with a small program called [OpenJOC](https://github.com/chyinan/OpenJOC), then plays the result like any other song.

This is experimental. It works with the streams that were tried, and some others may not play.

## Which files

- Atmos `.m4a` files (E-AC-3 with JOC), and `.ec3` / `.eac3` files.
- Songs are found when you scan your folders, like all other songs. They show a small **Spatial** mark in the lists and under the song's name in the player. Hover it to see how the song plays.
- Files from streaming services are usually copy-protected. Dreepy cannot play those.

## How they play

Settings, **Spatial audio** opens the choices in place, under **Atmos songs**; **All options** there has the rest. Switch while a song plays: it goes on at the same place with the new head.

![Spatial audio](../screenshots/spatial.webp)

| Choice | What you hear |
|---|---|
| **Dreepy head** | The song is mixed down for two ears with a real measured head, which most listeners find natural. The default. |
| **KU100 head** | The same with the Neumann KU100 dummy head. |
| **KEMAR head** | The same with the KEMAR dummy head. Try it if the others sound odd. |
| **Stereo** | A plain stereo mix, with no head model. |

**Load .sofa** adds a head of your own from a SOFA file (SimpleFreeFieldHRIR). It stays in your browser.

**Virtual speakers** sets how many speakers are placed around you: 7.1.4, or 9.1.6 with wide and top middle speakers.

The heads are for headphones. On speakers, choose **Stereo**.

## Stereo songs: the room file

A **room file** is a room's sound for headphones, an impulse response (BRIR): a WAV with 4 channels, L to L, L to R, R to L and R to R. Load it under **Stereo songs**. It works on stereo songs, and on Atmos songs set to **Stereo**. Atmos songs played with a head skip it.

## Seeing it

Click the cube button in the player bar, or **Spatial** next to the song's name. Click it again, or press Escape, to close.

![The Spatial audio view, with example levels](../screenshots/spatial-view.webp)

- You look into a room from behind the listener. The front is at the top.
- Each group of bars is a speaker: it stands on it and is turned the way the speaker is. The bars go from low to high sound, and longer is louder. Equal levels are equally long in the room, so a speaker far from you shows shorter ones. The speakers on the ceiling have **Top** in their name.
- Each diamond is a group of sounds the song places in the room. The louder it is, the bigger the diamond. Its line goes down to the floor, so you see how high it is. A sound that moves leaves a trail; one that is only put somewhere else does not. One that is silent for two seconds disappears until it sounds again.
- The colours of a speaker go from low to high sound. The key is at the bottom.
- Drag to turn the room, scroll or pinch to zoom, double-click an empty place to go back. Point at a speaker or a diamond to read what it is.
- A sound that stands exactly on a speaker has no diamond: its logo is under the speaker's name. Seen from outside, stereo songs show their two speakers larger and closer.
- The small logo under a diamond is the kind of sound it carries, judged over a few seconds: sub-bass, bass, instrument, vocals or shimmer (cymbals, chimes). A mix of several has none. It is a good guess, not a fact: a guitar with many bent notes can pass for a voice.
- **Studio** and **Living room** at the top are two looks of the same room. They show the same things. The living room is furnished, with a glass door to a garden at sunset. In it, **Speakers** and **Walls** show or hide the loudspeakers and the walls (the garden goes with the walls). **Ring** shows the same song as lines of light around the listener.
- **Room**, **Listener** and **Above** at the bottom choose where you see it from, and each look remembers its choice. From the **Listener** you sit where the song is heard from: drag, or use the arrow keys, to look all round and up. Looking around changes only the picture, not the sound, and a click on a speaker or a sound still hears only that one.
- A stereo song lights only the left and right speakers.
- In full screen the buttons and the pointer go away after three seconds without a move, as do Ring's names, and come back with the next one.

![The living room](../screenshots/spatial-living.webp)

## Turning your head

While an Atmos song plays on a head model, **Turn head** in the Spatial audio view shows a head under the room. Drag it to turn your head: the sound stays where it is in the room, so what was in front moves to one ear. The arrow keys turn it too. Double-click it, or press **Front**, to face front again. There is no head tracker to set up: the head moves only when you move it. Pick **Sound** beside it to see the same thing the other way round: the head stays still and you drag a ball around it, to where the front of the mix should come from.

- You can turn all the way round, and look up or down as far as 60°.
- Seen from **Listener**, the picture turns with your head, and dragging the picture turns the head too. The other views stay where they are.
- A turned head can make a sound louder than it is facing front. Dreepy turns those moments down, so that nothing gets louder than the volume allows.
- It stays on, also with the view closed, until you press **Turn head** again or restart the app.
- Switching it on or off makes the song load again at the same place, so there is a short pause. Turning is heard almost at once.
- It uses noticeably more power, most with 9.1.6. If the sound crackles, switch it off.
- It has no effect in **Stereo**.

## Hearing one part

While an Atmos song plays, the queue panel has a second tab, **Isolation**. **Isolate** in the Spatial audio view opens it too.

![The Isolation tab](../screenshots/isolation.webp)

- Click a speaker or an object to hear only that one. Click it again for the whole song.
- For more than one, switch on **Pick several**, or hold Shift. You can mix speakers and objects.
- Click the big **Speakers** header for only the sounds that stand on a speaker, or **Objects** for only those placed elsewhere in the room. Many songs have none of the second kind.
- An object is listed once it has made a sound. Its logo is the one from the room.
- The small buttons above the objects (**Sub-bass**, **Bass**, **Instrument**, **Vocals**, **Shimmer**) play only the objects that carry that kind of sound now, wherever they stand. An object that changes its kind joins or leaves while the tab is open.
- You can also click speakers and objects in the Spatial audio view.

It stays on while you do something else, for example to compare heads. The player bar shows what you hear, and a click there brings the whole song back. On headphones a part can be a little quieter alone than in the song.

The song is decoded a second time for this, so it uses more power while it is open. The first opening needs a connection.

## The head model download

A head needs a head model file (2.8 MB for the Dreepy head, 18 MB for KU100 and KEMAR). Dreepy downloads it once, the first time you choose it, and keeps it in your browser. You see the progress on its card.

If the download fails, Dreepy says so and plays in stereo until it works. Press **Try again** to retry.

## Loudness

Dreepy measures each song so all songs sound equally loud. For Atmos songs this takes a little while, with the progress next to the artist, so the song starts at once with a safe guess, and the real value is used the next time you play it. Songs are measured again when you change the choice above. This happens in the background and does not slow the page.

## Limits

- OpenJOC is experimental. If a song will not play, Dreepy says it is not supported yet.
- Only the web version plays these songs.
- The first song after opening the app can take a second or two to start.
- Seeking works anywhere in the song.

Back to the [guide](README.md).
