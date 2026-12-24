# Android: where it stands (2026-12-24, wrapped up on the user's word)

Branch `claude/zealous-goodall-yu2615`. No thread or subthread of the Android work is running, and none has a wake-up set.
How the app is put together and how to build it: [NOTES.md](NOTES.md).

## State
All parts are written and pushed. The app has run on the user's phone (Samsung SM-A536B) with a Moondrop Dawn Pro2: it
plays, and Dreepy's USB driver streamed 44.1 kHz with no transfer errors. Use the release build
(`./gradlew :app:assembleRelease`, signed with the debug key): the debug build is much slower.
Fixed after that first run: covers and lists (slow), the screen changing while seeking and a jerk on release, volume keys
lagging on the DAC (read-back asked for a master control the DAC lacks; a likely cause, not confirmed on the DAC). Added:
single songs, "DAC at full, volume in Dreepy", unrestricted background use.
New, waiting for the wire protocol from the desktop thread: `docs/next/SYNC_AND_HEAD.md`.

## Not tested
Only what the user reports has run on real hardware. Not on a phone yet: the fixes and additions above, and
- playback of other formats, Atmos files, the media notification and audio focus, measuring real files;
- library: lrclib.net, speed with thousands of songs, single-file permissions;
- screens: SOFA and room files, head model download, keyboard, TalkBack;
- sync: the whole of it on a device (the website's own sync code has run against the Kotlin side on the JVM);
- USB: DAC at full, the bit-perfect mixer route, plugging and unplugging, other DACs.
The cloud emulator (software, no KVM) runs the app and draws its first screen; its own system service crashes under load.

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
1. On the phone, with the release build: covers and scrolling, seeking, the DAC's volume keys, a few formats and an Atmos
   file, lock screen controls, sync with the website.
2. With the DAC, starting at low volume: plugging and unplugging leave the song paused; "DAC at full" (check that
   switching it on and off does not change the loudness).
3. Fix what that finds, then the gaps above that matter to the user. Sign a release with a key of its own.
4. Compressed sync and head tracking: the phone side, once `docs/next/SYNC_AND_HEAD.md` has the protocol.
5. When the web version is removed (the user's call): `web/android/`, `scripts/e2e-android*.ts` (no longer run against
   the app) and the Capacitor entries in `package.json` (`apk` there is broken now).
