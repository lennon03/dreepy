# Lyrics and Last.fm

## Lyrics

Press the microphone button in the player bar. The lyrics open on the right, in place of the queue. Click a line to jump to it.

![The lyrics panel](../screenshots/lyrics.webp)

Dreepy looks in this order:

1. A file next to the song with the same name: `Song.lrc` or `Song.txt`.
2. The song's own tags.
3. [lrclib.net](https://lrclib.net), only after you press **Look up online**, or turn it on under Settings, **Advanced**, **Library**. It is sent the title, artist, album and length.

Lines can only be clicked when the lyrics have times.

## Last.fm

Open Settings, **Advanced**, **Library**, and press **Connect** under **Last.fm**. It is there only on a site that has a Last.fm key. A song counts once you have heard half of it, or 4 minutes. Songs of 30 seconds or less, and songs without an artist, are not sent. Plays that cannot be sent are kept and sent later.

## Last.fm on your own site

On a site without a key, Settings does not show Last.fm. To add one:

1. Create one at [last.fm/api/account/create](https://www.last.fm/api/account/create).
2. In Vercel, open the project's environment variables and add `LASTFM_API_KEY` and `LASTFM_API_SECRET`.
3. Deploy again.
