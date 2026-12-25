# Android: where it stands (2026-12-24, after the UI review)

Branch `claude/zealous-goodall-yu2615`. No thread or subthread of the Android work is running, and none has a wake-up set.
How the app is put together and how to build it: [NOTES.md](NOTES.md).

## State
All parts are written and pushed. The app has run on the user's phone (Samsung SM-A536B) with a Moondrop Dawn Pro2: it
plays, and Dreepy's USB driver streamed 44.1 kHz with no transfer errors. Use the release build
(`./gradlew :app:assembleRelease`, signed with the debug key): the debug build is much slower.
Fixed after that first run: covers and lists (slow), the screen changing while seeking and a jerk on release, volume keys
lagging on the DAC (read-back asked for a master control the DAC lacks; a likely cause, not confirmed on the DAC). Added:
single songs, "DAC at full, volume in Dreepy", unrestricted background use.
Then: head tracking sent to a computer (Sound, spatial) and the phone's side of compressed sync (`docs/next/SYNC_AND_HEAD.md`),
and the animations of `docs/next/ANIMATIONS.md`: its four reference items and the 19 ideas in [ANIMATION_IDEAS.md](ANIMATION_IDEAS.md),
each with a switch on the Animations page. All are on by default except "covers fade in" (its cost in frames is not measured).
Then: the gaps below, and a UI audit with the explaining text cut down ([UI_AUDIT.md](UI_AUDIT.md), which lists what it
did not fix).
Then: a design review on pictures of every screen, with the fixes, new controls for the settings and a pass over all animations
([UI_REVIEW.md](UI_REVIEW.md): what changed, what was not done, what only a phone can tell). USB DAC and Appearance are pages of
the settings now, and the mini player always comes back after Now Playing closes. Last check: release build, unit tests and lint with no errors.

## Not tested
Only what the user reports has run on real hardware. Not on a phone yet: the fixes and additions above, and
- the UI review's changes, all of them: smoothness above all (nothing was timed);
- the UI audit's changes: TalkBack, keyboard use, landscape with a cutout, other locales; Undo for a removed song and
  the new confirmations have no tests;
- theatre mode, the blur (its cost while scrolling), the pinch morph with real fingers, the measuring notification and
  its permission question, sync of single songs;
- animations: nothing measured or seen on a device. Check a long grid and fast scrolling, the back gesture following the
  finger (never run), swipe speeds, the like haptic, the dragged queue row, landscape, "Fast animations", reduced motion;
  never looked at in pictures: waveform growth, scroll bubble, messages, menu shake, row removal, cover fade;
- head tracking with a real computer; syncing compressed (Opus) copies to the phone;
- playback of other formats, Atmos files, the media notification and audio focus, measuring real files;
- library: lrclib.net, speed with thousands of songs, single-file permissions;
- screens: SOFA and room files, head model download, keyboard, TalkBack;
- sync: the whole of it on a device (the website's own sync code has run against the Kotlin side on the JVM);
- USB: DAC at full, the bit-perfect mixer route, plugging and unplugging, other DACs.
The cloud emulator (software, no KVM) runs the app and draws its first screen; its own system service crashes under load.

## Gaps closed after the wrap-up (2026-12-24; none of it run on a phone)
Clear history; "coming up" under shuffle; "Measure all songs" in a foreground service; DAC volume keys and the media
session; single songs in phone sync (copy from the phone only); "USB DAC output" in the output menu; "Compare while
tuning"; theatre mode; a short guide of the app's own (`app/src/main/assets/guide`); blur behind the mini player, tab bar
and sheets (Android 12+); the pinch morph between densities; the narrower animations below.

## Known gaps against the old app
- No Isolation tab: the core's Atmos decoder cannot solo objects or speakers (the web uses a patched OpenJOC, which the
  new apps do not take). It needs a core change first.
- Gapless playback: the next song is prepared on the same sink when the rules allow (`PlayerCore.follower`, `Engine`); else,
  and on a DAC when the format differs, it loads as before. Encoder delay is whatever Android's decoder trims. Not yet heard
  on a device.
- Library mode (`playback/LibraryMode.kt`): the route is checked before every written piece; only a phone can show that no
  sound reaches the speaker when headphones are pulled. The computer has no such mode.
- Artist banners (TheAudioDB) and the wishlist (Deezer) were written without reaching either service: check real answers.
- The link with a computer: `docs/next/LINK.md`.
- Selection bar, the pages' top buttons: no blur (they lie inside what would be blurred).
- "Compare songs" adds the song that plays, the queue, or a song from its menu; it has no song or playlist picker of its own.
- Theatre mode: no long press on the title for its menu, and the screen may sleep.
- USB: upstream's anti-freeze silent-track guard is not ported; Xiaomi XRING hub mode keeps the driver off.
- Settings graphs are plain versions of the web's. The "settings fidelity" rework is for desktop only: do not do it here.

## Still narrower than the animation list
- Menu links ("Go to artist", "Go to album") and the artist in Now Playing have no tile to fly from: the page slides.
- A Back gesture on a deeper page or a settings sub-page shows the plain ground under it, not the page it goes back to.
- A pinch morph moves what is on screen in the new layout; items that leave the screen do not travel out.

## Next steps
1. On the phone, with the release build: covers and scrolling, seeking, the DAC's volume keys, a few formats and an Atmos
   file, lock screen controls, sync with the desktop app.
2. With the DAC, starting at low volume: plugging and unplugging leave the song paused; "DAC at full" (check that
   switching it on and off does not change the loudness).
3. Fix what that finds, then the gaps above that matter to the user. Sign a release with a key of its own.
4. Head tracking and compressed sync with the desktop app on a real network.
5. When the web version is removed (the user's call): `web/android/`, `scripts/e2e-android*.ts` (no longer run against
   the app) and the Capacitor entries in `package.json` (`apk` there is broken now).
