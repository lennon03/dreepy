# Spatial audio (E-AC-3 JOC)

Some songs come with 3D sound (Dolby Atmos music). They are stored as E-AC-3 with object data, usually in `.m4a` files, and sometimes as bare `.ec3` or `.eac3` files. Browsers cannot play them, so Dreepy decodes them itself with a small program called [OpenJOC](https://github.com/chyinan/OpenJOC), then plays the result like any other song.

This is experimental. It works with the streams that were tried, and some others may not play.

## Which files

- Atmos `.m4a` files (E-AC-3 with JOC), and `.ec3` / `.eac3` files.
- Songs are found when you scan your folders, like all other songs. They show a small **Spatial** mark in the lists and under the song's name in the player. Hover it to see how the song plays.
- Files from streaming services are usually copy-protected. Dreepy cannot play those.

## How they play

Settings, **Library**, section **Spatial audio (E-AC-3 JOC)**. It shows when your library has such songs.

| Choice | What you hear |
|---|---|
| **Headphones (KU100 head)** | The song is mixed down for two ears with a measured head model. The default. |
| **Headphones (KEMAR head)** | The same with another head model. Try it if the first sounds odd. |
| **Stereo** | A plain stereo mix, with no head model. |

The headphone choices are for headphones. On speakers, choose **Stereo**.

A song that is already mixed for headphones is not run through the room sound (BRIR) again.

## The head model download

A headphones choice needs a head model file (about 14 MB). Dreepy downloads it once, the first time you choose it, and keeps it in your browser. You see the progress in the same place.

If the download fails, Dreepy says so and plays in stereo until it works. Choose the option again to retry.

## Loudness

Dreepy measures each song so all songs sound equally loud. For Atmos songs this takes a minute or two, so the song starts at once with a safe guess, and the real value is used the next time you play it. Songs are measured again when you change the choice above. This happens in the background and does not slow the page.

## Limits

- OpenJOC is experimental. If a song will not play, Dreepy says it is not supported yet.
- Only the web version plays these songs.
- The first song after opening the app can take a second or two to start.
- Seeking works anywhere in the song.

Back to the [guide](README.md).
