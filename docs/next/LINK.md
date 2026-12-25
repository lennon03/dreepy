# The lasting link between phone and computer

Separate from the library sync (port 47800, `SYNC_AND_HEAD.md`), which is unchanged. Phone: `android/.../link/`
(`LinkServer.java` is the protocol). Computer: `desktop/sync/src/link.rs`, `desktop/src/link.rs`, the "Phone" tab.

## What it does

- Stays: the pairing is kept on both sides, the computer reconnects by itself (and finds the phone again after its address
  changed), the phone keeps a foreground service (type `connectedDevice`) with a notification and "Turn off".
- Data sync, when connected and then every 10 minutes (and "Sync now"): loudness that is missing (never replaced), play
  counts (each side keeps its own count and the other's, so nothing is counted twice), likes (three-way, so removals stay).
  Songs are matched by file name and size, then title, artist, album and length; where in doubt, not at all.
- Wishlist, in the same data sync, only while it is on at both ends: three-way by the source's ids, so a wish removed on
  one side goes on the other. A phone that says nothing about a wishlist (an older app) is not taken to have an empty one.
- New songs to the phone (off until a folder is chosen on the phone, "Get new songs from the computer"; a box on the
  computer's Wishlist page stops it too): wished songs in the computer's library that the phone has not got are sent over,
  with their lyrics and folder covers, as they are (no compressed copies), at their path inside the library folder. Each is
  sent once: one removed on the phone does not come back. Nothing on the phone is replaced. A push starts with a data sync.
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
  `pause`, `state`, `sound`, `sound.profile`, `sound.edit`, `sound.copy`, `file.begin`, `file.put`, `file.end`,
  `file.done`.
- A file goes over in pieces of 1 MiB (base64 in the sealed JSON), one file at a time. `android/.../link/Inbox.kt` gathers
  it in the app's cache and writes it into the folder only when whole, under a temporary name first (the receiving code of
  the library sync).

## Threat model

Plain HTTP on the local network, so this is what holds:

| Someone on the same network | Result |
|---|---|
| Listens | Sees that the two talk, the pairing id, sizes and times. Not the contents, not the keys. |
| Sends requests without a key | 401. Ten bad ones block the address for a minute. |
| Replays or edits a request or answer | Refused: counter, GCM tag, binding of answer to request. |
| Sits in between during pairing | The two numbers differ (one chance in a million to match; the commitment stops searching for it). |
| Pairs their own computer | Needs the window open on the phone and a yes on the phone. |
| Has the computer's key file | All that a paired computer may, below, until unpaired on the phone. |
| Floods the port | At most 8 connections at once, 8 MB per request, 15 s to send it; can make the link unreachable. |

Only private, link-local and carrier-grade NAT addresses are answered. The phone's keys are in `noBackupFilesDir`; the
computer's in `dreepy-link.json` in the player's data folder (mode 600 on Unix, unprotected otherwise): whoever reads that
file can act as the computer until the phone unpairs it. A paired computer is trusted with: the song list, play counts and
likes (read and write), loudness where missing, starting and pausing playback, the sound settings, the wishlist (read and
write, while it is on), and, only after the phone's user chose a folder for it, adding song, lyrics and cover files to that
folder. It cannot replace or delete a file there, and names that would leave the folder are refused.

Unpairing on the phone drops the key at once. Unpairing on the computer forgets its own key; the phone's entry stays until
unpaired there.

## Not tried on devices

Pairing and sealed requests are tested computer to computer (`desktop/sync/link-test.sh` runs the phone's real server). Still
to be seen on a phone: songs arriving through a real storage provider and the library reading them, the folder permission
screen, large files over Wi-Fi, how long the link holds with the screen off (Doze, the maker's battery saving; no wake or Wi-Fi lock
is taken), UDP discovery through the Wi-Fi's broadcast filtering, the service being started again after the system ends it.
