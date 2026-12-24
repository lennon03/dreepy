# Compressed sync and phone head tracking (user request, 2026-12-24)

Owners: the desktop thread writes the wire protocol section here first (both features), then the desktop side and anything in `core/`. The Android thread builds the phone side to it.

## Compressed sync
User: "a compressed sync which compresses everything to opus on the non-main library (main stays high quality meaning flac)".
- Desktop needs a sync client again (this ends "phone sync is paused"). The Android server exists.
- A setting says which device is the main library. Main files are never changed, replaced or deleted by a compressed copy.
- The other device gets Opus (default 160 kb/s, adjustable). Tags, cover, lyrics, ReplayGain and measured loudness carry over.
- A FLAC and its Opus copy count as the same song on later syncs, including playlists, likes and conflicts. Nothing is encoded twice, and an Opus copy never goes back to main as a new song.
- Defaults (tell the user if they must change): E-AC-3/Atmos files are copied as they are, since Opus would lose the spatial audio; files already lossy are copied as they are, not re-encoded. Songs that exist only on the non-main device sync to main unchanged.
- Uncompressed sync stays as it is.

## Head tracking with the phone
User: connect phone and desktop over Wi-Fi, the phone "acts as a gyroscope for headtracking (like stuck to the head) and on pc you can click 'i'm facing straight ahead'", plus "a setting for which direction is phone facing", else turning right may move the sound the wrong way.
- Phone: a head tracker screen that streams its orientation (game rotation vector, high rate, small UDP packets), keeps working with the screen dimmed, pairs with the same code as sync.
- Desktop: connect, "I'm facing straight ahead" recentres, a setting for how the phone sits on the head (which way the screen faces and which way its top points), and a live head indicator to check left/right and up/down before trusting it.
- Applies to spatial (Atmos) songs in the binaural render: the sound stays where it is when the head turns. Losing the connection eases back to straight ahead.
- Put the orientation maths in `core/` with tests for every mounting choice and both turn directions.
- OpenJOC stays upstream and unpatched. If it cannot rotate the listener without a patch, rotate on our side (virtual speakers in core), and say which you did.
- Keep latency low and report the measured or estimated figure.
