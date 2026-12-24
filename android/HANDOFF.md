# Android: where it stands (2026-12-24, wrapped up on the user's word)

Branch `claude/zealous-goodall-yu2615`. No thread or subthread of the Android work is running, and none has a wake-up set.
How the app is put together and how to build it: [NOTES.md](NOTES.md).

## State
All parts are written and pushed: the Rust core through UniFFI, library, playback, USB DAC output (bit-perfect mixer, and
a driver over upstream's unchanged code), settings screens, main screens, phone sync.
At code `6f4a796`: debug and release (R8) builds pass, 206 JVM tests pass with none skipped, `lintDebug` has no errors.
The release APK is not signed.
Since then: single songs can be added; a system with no file picker gets a message instead of a crash (seen on the emulator).

## Not tested
**Nothing has run on a phone, an emulator or a DAC.** All checks are JVM and Robolectric, with fakes where Android's own
parts would be. In particular:
- playback: MediaCodec decoding, AudioTrack output, media session and notification, audio focus, waveform, Atmos files,
  measuring real files, "Measure all songs" running and stopping;
- library: the real Storage Access Framework and media index, permissions, lrclib.net, speed with thousands of songs;
- screens: folder and file pickers, permission prompts, head model download, SOFA and room files, smoothness while
  dragging on graphs (the math runs on the main thread), keyboard, TalkBack;
- sync: storage writes, the Wi-Fi address, "Allow changes", leaving and coming back (the website's own sync code has run
  against the Kotlin side on the JVM);
- USB: every route and safety rule on real hardware. The screenshots are not a phone.

## Known gaps against the old app
- Single songs (added under Library settings) are not synced; Android keeps about 500 such files (128 before Android 11).
  The picker has not been tried on a phone.
- Now Playing: no Theatre mode, guide, Isolation tab, "Compare while tuning" or USB menu item; no blur behind floating
  parts; pinch steps between densities without morphing; "Clear history" only hides it; under shuffle "coming up" does
  not leave out what was heard.
- USB: upstream's anti-freeze silent-track guard is not ported; Xiaomi XRING hub mode keeps the driver off; a DAC volume
  changed by the volume keys reaches the media session only at the next state change.
- "Measure all songs" runs without a service, so Android may stop it in the background.
- No gapless playback.
- Settings graphs are plain versions of the web's. The "settings fidelity" rework is for desktop only: do not do it here.

## Next steps
1. Install `app/build/outputs/apk/debug/app-debug.apk` on a phone: add a folder; play FLAC, MP3, Opus and an Atmos file;
   lock screen controls; change the phone volume and watch the boost; sync with the website.
2. With a USB DAC, starting at low volume: check a new DAC starts at -20 dB, that switching, plugging and unplugging leave
   the song paused, then the bit-perfect mixer route and the driver route.
3. Fix what that finds, then the gaps above that matter to the user. Sign a release.
4. When the web version is removed (the user's call): `web/android/`, `scripts/e2e-android*.ts` (no longer run against
   the app) and the Capacitor entries in `package.json` (`apk` there is broken now).
