# The lasting link between phone and computer

Separate from the library sync (port 47800, `SYNC_AND_HEAD.md`), which is unchanged. Phone: `android/.../link/`
(`LinkServer.java` is the protocol). Computer: `desktop/sync/src/link.rs`, `desktop/src/link.rs`, the "Phone" tab.

## What it does

- Stays: the pairing is kept on both sides, the computer reconnects by itself (and finds the phone again after its address
  changed), the phone keeps a foreground service (type `connectedDevice`) with a notification and "Turn off".
- Data sync, when connected and then every 10 minutes (and "Sync now"): loudness that is missing (never replaced), play
  counts (each side keeps its own count and the other's, so nothing is counted twice), likes (three-way, so removals stay).
  Songs are matched by file name and size, then title, artist, album and length; where in doubt, not at all.
- Play on each other: the queue and position move over; nothing is streamed.
- The phone's sound from the computer: profile, boost, preamp, equalizer bands, and copying the computer's profile over.
  A remote change is never louder at any frequency than before: the excess comes off the phone's app volume
  (`SoundStore.changeRemote`).

## Protocol

HTTP, port 47820 (or 47822, 47823, any free one). UDP 47821 answers "where is pairing X" with the port.

- Pairing only while the window is open on the phone (two minutes, five tries, one computer at a time). ECDH on P-256;
  the computer commits to its key before it sees the phone's; both show six digits from the shared secret; the phone's user
  says yes. Keys: HMAC-SHA256 from the secret and the whole transcript, one per direction, 256 bits.
- Everything after: `POST /link`, header `x-dreepy-peer`, body AES-256-GCM (12 random bytes, then the sealed JSON behind
  an 8-byte counter). The counter must rise (replays get 409); the answer is bound to the request's counter.
- Operations: `hello`, `poll` (the computer's long poll, carrying the phone's requests), `done`, `data`, `apply`, `play`,
  `pause`, `state`, `sound`, `sound.profile`, `sound.edit`, `sound.copy`.

## Threat model

Plain HTTP on the local network, so this is what holds:

| Someone on the same network | Result |
|---|---|
| Listens | Sees that the two talk, the pairing id, sizes and times. Not the contents, not the keys. |
| Sends requests without a key | 401. Ten bad ones block the address for a minute. |
| Replays or edits a request or answer | Refused: counter, GCM tag, binding of answer to request. |
| Sits in between during pairing | The two numbers differ (one chance in a million to match; the commitment stops searching for it). |
| Pairs their own computer | Needs the window open on the phone and a yes on the phone. |
| Floods the port | At most 8 connections at once, 8 MB per request, 15 s to send it; can make the link unreachable. |

Only private, link-local and carrier-grade NAT addresses are answered. The phone's keys are in `noBackupFilesDir`; the
computer's in `dreepy-link.json` in the player's data folder (mode 600 on Unix, unprotected otherwise): whoever reads that
file can act as the computer until the phone unpairs it. A paired computer is trusted with: the song list, play counts and
likes (read and write), loudness where missing, starting and pausing playback, the sound settings.

Unpairing on the phone drops the key at once. Unpairing on the computer forgets its own key; the phone's entry stays until
unpaired there.

## Not tried on devices

Pairing and sealed requests are tested computer to computer (`desktop/sync/link-test.sh` runs the phone's real server). Still
to be seen on a phone: how long the link holds with the screen off (Doze, the maker's battery saving; no wake or Wi-Fi lock
is taken), UDP discovery through the Wi-Fi's broadcast filtering, the service being started again after the system ends it.
