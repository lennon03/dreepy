# Compressed sync and phone head tracking (user request, 2026-12-24)

Owners: the desktop thread writes the wire protocol section here first (both features), then the desktop side and anything in `core/`. The Android thread builds the phone side to it.

## Compressed sync
User: "a compressed sync which compresses everything to opus on the non-main library (main stays high quality meaning flac)".
- Desktop needs a sync client again (this ends "phone sync is paused"). The Android server exists.
- A setting says which device is the main library. Main files are never changed, replaced or deleted by a compressed copy.
- The other device gets Opus (default 320 kb/s, adjustable). Tags, cover, lyrics, ReplayGain and measured loudness carry over.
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

## Wire protocol (desktop thread, 2026-12-24)

### Compressed sync: the phone's server does not change
The sync stays the v1 HTTP one (`android/.../sync/SyncServer.java`, port 47800, `x-dreepy-code`): same requests, same
manifest, same playlist ops. The computer does all of it, including the encoding, whichever side is main, so **the phone
never needs an Opus encoder** and needs no "main library" setting.

What the phone must do:
- Accept `PUT` and list `.opus` files (already in `KINDS`).
- Read from an `.opus` file the Vorbis comments it would read from a FLAC: tags, `LYRICS`, `METADATA_BLOCK_PICTURE`,
  `REPLAYGAIN_*`.
- Optional: if a file has `DREEPY_LOUDNESS_LUFS` and `DREEPY_PEAK_DB` (the computer writes them when it has measured the
  song), use them instead of measuring.

How the computer pairs files (its own rule, nothing on the wire): a lossless file and a `.opus` with the same folder and
name, and lengths within 2 s, are one song. Its copies carry the comment `DREEPY_COPY=<fingerprint of the original>`, and a
file with that comment is never added to the main library.

### Head tracking: UDP, phone port 47810
The phone listens on its Wi-Fi address while the head tracker screen is in front, and shows the address and a new 6-digit
code, as the sync screen does. The computer speaks first; the phone answers to the address the packet came from. One
computer at a time.

Every datagram starts with 8 bytes: `44 52 48 54` ("DRHT"), version `u8` = 1, type `u8`, `u16` 0. Integers and floats are
big-endian (Java's `ByteBuffer` default). Datagrams with another magic, version or length, or (after the welcome) another
session, are ignored.

| Type | Name | From | Body after the 8 bytes | Total |
|---|---|---|---|---|
| 1 | HELLO | computer | code: 6 ASCII digits | 14 |
| 2 | WELCOME | phone | session `u32`, rate `u16` (Hz asked of the sensor), sensor `u8` (0 game rotation vector, 1 rotation vector), `u8` 0 | 16 |
| 3 | DENIED | phone | reason `u8`: 1 wrong code, 2 locked out, 3 another computer is connected | 9 |
| 4 | KEEPALIVE | computer | session `u32`, nonce `u32` | 16 |
| 5 | ECHO | phone | session `u32`, nonce `u32` (as received) | 16 |
| 6 | ORIENTATION | phone | session `u32`, sequence `u32`, sensor time `u64` in µs, `w x y z` as `f32` | 40 |
| 7 | BYE | either | session `u32` | 12 |

- Codes: as sync. After 5 wrong ones, DENIED 2 for 30 s and a new code.
- The computer repeats HELLO every 500 ms until answered (give up after 5 s), then sends KEEPALIVE every second. A HELLO
  with the right code from the connected computer's address gets the same WELCOME again.
- The phone sends ORIENTATION at about 100 Hz (`samplingPeriodUs` = 10000) from the WELCOME on, and stops, forgetting the
  session, after 5 s without KEEPALIVE.
- The computer drops packets whose sequence is not newer than the last (wrapping compare), and eases back to straight ahead
  after 500 ms without one.
- `w x y z` is the sensor's own quaternion, **unchanged**: `TYPE_GAME_ROTATION_VECTOR` gives
  `values = (x, y, z, w)`; send `w = values[3]`. Device axes are Android's natural ones (x right of the screen, y towards
  its top, z out of the screen), whatever the screen rotation. No `remapCoordinateSystem`: how the phone sits on the head
  and recentring are the computer's job.
- Latency shown on the computer comes from KEEPALIVE/ECHO round trips plus the sensor period and the audio buffer.
