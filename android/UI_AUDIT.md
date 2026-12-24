# Android UI audit (2026-12-24)

Criteria: Vercel Web Interface Guidelines (vercel-labs/web-interface-guidelines), applied to Compose. Paths are under
`app/src/main/java/app/dreepy/player/ui/`; line numbers are those of commit `88be0c6`, before the fixes.
Nothing here was run on a phone or with TalkBack.

## Findings and fixes

### Touch targets (48 dp)
- common/Ui.kt:74,111,158 icon buttons 44/42 dp, wide buttons 40 dp → never under 48 dp
- player/Queue.kt:149,205; library/Pages.kt:174; library/SearchPage.kt:193; player/NowPlaying.kt:484,575; sound/AbStrip.kt:77-79 icon buttons of 30–40 dp next to each other → 48
- sound/Widgets.kt:310 number steppers 36 dp → 48; sound/EarPage.kt:435 hold chip 40 → 48; sound/Widgets.kt:248 pickers 40 → 48
- player/Queue.kt:106,147,170; player/Dock.kt:181; player/NowPlaying.kt:602 "Clear", shuffle/repeat, tabs, volume bar, foot buttons under 48 → 48
- library/SearchPage.kt:118 filter chips 34 dp → same look in a 48 dp slot
- library/ZoomList.kt:453 scroll handle 28 dp wide → 48 while it shows (28 while invisible, so it covers no more of the rows)
- theatre/Theatre.kt:131,228 header 44 → 48; transport spacing 14 → 10 so five 48 dp buttons still fit
- Left as is: isolated text links and the drag bar of Now Playing. Compose already widens their touch area to 48 dp and nothing is next to them.

### TalkBack and semantics
- sound/Widgets.kt:222; sound/SoundPage.kt:117; usb/UsbSettings.kt:323; sound/PreviewCard.kt:126; sound/Spatial.kt:184; head/HeadScreen.kt:114 row and switch were two targets → one toggleable row
- sound/Spatial.kt:113; sound/SpatialRows.kt:31 radio rows → one selectable row (the second line is read too)
- sound/SoundPage.kt:104; sound/EarPage.kt:435 "hold" buttons did nothing for TalkBack or a keyboard → a click switches them; Enter/Space holds
- common/Reorder.kt:174 reordering by drag only → tap the handle for "Move up/Move down"; TalkBack custom actions
- sound/Widgets.kt:248; usb/UsbSettings.kt:335 pickers read their label and not the chosen value → state description
- theatre/Theatre.kt:131; player/Dock.kt:110 toggles shown by colour only, mini player without the song → state description
- sound/Widgets.kt:154; sound/AdvancedPage.kt:27; sound/EarPage.kt:479; sound/EarCard.kt:100; sound/SoundPage.kt "Equalizer"/"Spatial audio" rows: "›▸▾" glyphs read aloud, open state not said → glyphs hidden, state said
- common/Sheets.kt:104 checked menu items not marked → selected
- LoudWhy, Live math and boost number lines read piece by piece → merged
- sound/EarCompare.kt:264,310 progress dots and graph had no name → "Question n of m", "Boost by volume"
- common/Sheets.kt, library/Pages.kt, SearchPage, settings, sync, head pages: screen changes not announced → pane titles
- Titles and section names are headings

### Changing messages (live regions)
- Root.kt:289 errors, warnings (`Note`), sync and head tracking errors, lyrics state, USB status, "No results", copied/saved lines, "tap again to delete" → polite live regions
- Root.kt:193 messages left after 4 s whatever the phone's timeout setting → uses the recommended timeout
- Root.kt:193 errors were drawn under Now Playing and theatre mode → drawn over them too

### Focus and keyboard
- player/SeekBar.kt:211, player/NowPlaying.kt:602 seek and volume bars not reachable by keys → focusable, left/right step, focus border
- Hold buttons: focusable with a border (above)

### Contrast
- theme/Theme.kt:31 error red 4.2:1 on glass → `#F06262`
- player/Backdrop.kt:36 + white at 66% on the cover's colours, about 3:1 at the top → backdrop darker (112/96 → 92/80), secondary white 75%
- player/Lyrics.kt:117,118 other lines at 25% and 44% → 45% and 60%
- player/Queue.kt history rows at 55% → 75%; seek line and volume tracks 20% → 35%; queue "more" dots 50% → 66%

### Typography and locale
- library/LibraryScreen.kt:211 `...` → `…`; loading lines end with `…` ("Scanning…", "Measuring…", notification title)
- sound/GraphScale.kt:72, common/Format.kt, usb/Formats.java decimals were always a point → the phone's locale (typed numbers accept a comma and any digits); counts are grouped
- Number columns and times jumped → tabular figures (theme and graph text)
- Non-breaking spaces between numbers and units (dB, Hz, kHz, MB)
- Curly quotes in the strings touched and the guide; sentence case for "Add folders", "New playlist", "Liked tracks", "Repeat one"
- "# of Tracks/Albums" → "Tracks/Albums"

### Destructive actions
- player/Queue.kt:106 "Clear history" at once → asks first
- common/Actions.kt:179 "Remove" from queue, and removing from a playlist, at once → "Undo" for 6 s
- sound/EarPage.kt:188 removing a Set by ear dot, sound/EarCompare.kt "Start over", sound/Spatial.kt:149 removing the room file → ask first

### Forms
- Search fields' placeholders end with `…`; number examples are "e.g. 121…"
- sound/Widgets.kt:233 the decimal keypad often has no minus: preamp and gains could not be typed negative → phone keypad where the range goes below 0
- sound/ProfileRow.kt:64 "Save" closed silently on an empty name → disabled

### Empty and error states
- Library empty lines say the next step (rescan, star a song); lyrics fetch failure says to check the connection; no access to a folder says to remove and add it; failed actions say "try again"
- Vague button labels "Open", "Defaults", "Continue" → "Sync", "Start", "Reset markers", "Continue editing"

### Safe areas
- Root.kt, common/Sheets.kt, player/NowPlaying.kt:368, head/HeadScreen.kt: a turned phone drew under the cutout or side navigation bar → side insets
- head/HeadScreen.kt did not scroll (cut off when turned or with large text) → scrolls

### Passed
Content descriptions on icon-only buttons and graphs; decorative covers silent; lists lazy; long titles ellipsize or wrap
(capped the few that pushed controls away: NavRow value, compare group name); reduced motion ("Remove animations" turns
the app's own animations off and Compose's end at once); animations are interruptible; confirmations on playlist,
folder, profile, group, filter, marker and result removal; Back and predictive back; notifications (ongoing, silent,
with Stop); no animated autoplay besides playback progress.

## Web-only rules (not applied)
- `aria-*`, semantic HTML, `<a>` vs `<button>`, skip link, `scroll-margin-top`: HTML; Compose semantics used instead
- `:focus-visible`, `outline`, hover states: CSS and mouse; Material's ripple shows focus
- `autocomplete`, `name`, `spellCheck`, `htmlFor`, paste blocking, `beforeunload`: browser forms and navigation (nothing blocks paste; drafts are kept)
- `transition: all`, `transform-origin`, SVG `transform-box`, `will-change`: CSS
- `<img>` size, lazy loading, preconnect, font preload, video vs GIF, layout reads, controlled inputs: web loading and DOM
- URL state and deep links: no URLs; state survives rotation
- `touch-action`, tap highlight, `overscroll-behavior`, `user-scalable`: browser gestures
- `color-scheme`, `theme-color`, native `<select>`: browser chrome; the app is dark and draws edge to edge
- `Intl`, `Accept-Language`, `translate="no"`, hydration: browser and server rendering (Java locale APIs used instead)
- Title Case: Material and Android use sentence case

## Not fixed
- The A–Z letter strip is 22 dp wide: 48 dp would cover each row's menu. Scrolling does the same job.
- The graphs have a name and the numbers above them, but no spoken description of the curve. They were not reworked (as asked).
- "Stop" in Set by ear compare still acts at once: it is how the sound is stopped and the volume goes back.
- Removing a song from the compare strip has no undo: nothing is lost, "Add this song" puts it back.
- Out-of-range or unreadable numbers are corrected silently (the field shows the value in use) with no inline message.
- A few untouched strings keep a straight apostrophe ("Don't know", "Can't tell", "song's").
- Times stay `m:ss` in every locale. Scan report and USB diagnostics stay in English with a point (they are for reporting bugs).
- Most strings are still written in the code, not in resources; there is no translation.

## Strings removed or rewritten
| Before | After |
|---|---|
| Scanning your music... | Scanning… |
| Add Folders | Add folders |
| Artists, albums, tracks and playlists (empty search) | removed |
| Search your library | Search your library… |
| New Playlist | New playlist |
| Liked Tracks | Liked tracks |
| Repeat One | Repeat one |
| # of Tracks / # of Albums | Tracks / Albums |
| No song says its genre. / year. | No genres / years in your songs’ tags. |
| No composers yet. They are read from the songs' tags: songs scanned before need a rescan (Library settings). | No composer tags. Rescan in Library settings. |
| Nothing yet. Plays are counted from now on, once half a song (or 4 minutes) has been heard. | Nothing yet. A play counts after half a song or 4 min. |
| Nothing yet. A song appears here once half of it (or 4 minutes) has been heard. | Nothing yet. Songs show after half or 4 min played. |
| Songs you star appear here. | Star a song to add it here. |
| Hold a song or album and choose Add to playlist. | Hold a song or album, then Add to playlist. |
| Delete playlist? / “X” is removed. Its songs stay in the library. | Delete “X”? / Its songs stay in the library. |
| Playback stops and the queue is emptied. | Playback stops. |
| (none) | Clear history?; Removed from the queue; Removed from X; Undo; Move up; Move down |
| Could not X: failed | Could not X: try again |
| Pure is on: Dreepy's volume is off. Set it on the DAC | Pure: set the volume on the DAC |
| Measuring the loudness of this song n% | Measuring loudness… n% |
| Lyrics could not be fetched. | Lyrics could not be fetched. Check your connection. |
| Measuring loudness (notification) | Measuring loudness… |
| No access to "X" | No access to “X”. Remove it and add it again. |
| Phone volume is over your limit: n% (limit m%). The sound is cut. | Phone volume n% is over your m% limit. The sound is cut. |
| Buttons, tiles and rows give under the finger; Play and pause, shuffle, repeat and the chips; The star pops, with a light tick; The pill slides to the chosen tab; Cover and title leave one way, the next arrives from the other; A tapped cover grows into the page's header, and back; The line at hand grows and lights up; Bars grow in, and rise a little under the finger; Rows leave, close up and make room; The bar rises, marks and ticks pop; The queue's tab hops and shows a dot; It grows out of the edge and follows the finger; The first results fade up; It fades in, and its colour follows the cover | removed |
| Sideways on the cover or the mini player | On the cover and mini player |
| Android 14 and newer: the screen follows the swipe | Android 14 and newer |
| Cover, lyrics and queue trade places | Cover, lyrics, queue |
| Errors, an empty library and "press again" | Errors and prompts |
| As they are read. Off to start with: it may cost smoothness | May cost smoothness |
| The playing song's cover grows out of its tile | removed |
| No mini player while the tile is on screen. Off: the mini player stays | Hides the mini player while the tile shows |
| In from the bottom edge, and out again; Instead of pure black | removed |
| Your phone has animations removed, so none of these run. | Off: your phone has animations removed. |
| Your files stay on this device. | removed |
| Remove X from the library? Your files are not deleted. | Remove “X”? Your files are not deleted. |
| Scanning n / m | Scanning… n / m |
| n tracks in the library. | n tracks |
| Lets Dreepy list new songs at once from Android's media index | Finds new songs faster |
| Songs, playlists and likes over your Wi-Fi / Open | Over Wi-Fi / Sync |
| Measuring n / m | Measuring… n / m |
| n songs not measured yet. They are when they play. | n songs not measured |
| Songs play at an even loudness (LUFS) | Even loudness (LUFS) |
| Loudness by ISO 226 instead of LUFS | ISO 226 instead of LUFS |
| Dynamic, with an ISO 226 EQ in place of the volume boost | Dynamic, ISO 226 EQ instead of boost |
| 1 is the full ISO 226 difference | 1 = full ISO 226 |
| 0 is none, 1 is all of it | 0 none, 1 all |
| Louder than this, the sound is cut | Louder than this is cut |
| Turns all sound up or down (preamp) | removed |
| Quiet, normal and loud, as you hear them. | removed |
| Not used while the sound goes to the USB DAC | Not used with the USB DAC |
| Off. The boost follows Dreepy's own slider | Boost follows Dreepy’s slider |
| It cannot be read now / It cannot be read here. | Phone volume unreadable |
| Play a song to see why. | Play a song. |
| This song’s loudness is not measured yet. | Song not measured yet. |
| The loudness lab changes it further. | Loudness lab also applies. |
| this is not a Dreepy settings file, or it is damaged. | not a Dreepy settings file, or damaged. |
| Replace all your settings and profiles with the ones in this file? | Replace all settings and profiles with this file’s? |
| Defaults (row) | Reset |
| Go back to the built-in profile "X" with default headphones, markers, gain and boost amount, and the loudness lab off? Your other profiles and Set by ear results stay. | Back to “X” with default headphones, markers, gain and boost, loudness lab off. Other profiles and Set by ear results stay. |
| In 3D on headphones. Switch heads while a song plays. | 3D on headphones |
| 9.1.6 adds wide and top middle speakers. Experimental | 9.1.6 is experimental |
| There are no Atmos songs in your library yet. | No Atmos songs yet. |
| This phone on your head tells the computer which way you face / Open | Wear the phone as a head tracker / Start |
| Also Atmos songs played as Stereo. | Also Atmos played as Stereo |
| A room's sound for headphones (BRIR): a WAV with 4 channels, L to L, L to R, R to L, R to R. | A room for headphones: BRIR WAV, 4 or 2 channels |
| (none) | Remove room file / Remove “X”? |
| No peaking or shelf filters found in that file. | No peaking or shelf filters in that file. |
| …skipped n that cannot be used here | …skipped n unsupported |
| Added to every song (preamp) | removed |
| n dB more to avoid clipping | Clipping guard: n dB |
| Remove all EQ bands from this profile? | Remove all bands from this profile? |
| Set the bass and treble that sound right at a few volumes. Dreepy draws the curve through them. | Set bass and treble by ear at a few volumes. |
| Continue | Continue editing |
| Discard the changes to this result? It keeps the dots it had. | The saved dots stay. |
| Throw away the unfinished Set by ear? Its dots are not saved. | Its dots are not saved. |
| Leave this one | Leave unsaved? |
| Delete "X"? The sound in use stays. | Delete “X”? The current sound stays. |
| The player is at its loudest. Turn up the phone volume to go further. | Turn up the phone volume to go louder. |
| No group in this profile has a filter that is on and not 0 dB, so there is nothing to tune. | Nothing to tune: turn on a filter that is not 0 dB. |
| For each marker, move the volume until it fits the name, then press Set. (Play the song. …) | Set the volume to fit each name, then press Set. (Play the song, set the volume to fit each name, then press Set.) |
| (none) | Remove dot / Remove the dot at X?; Start over? / Your answers are not saved. |
| No curve: the quietest volume is not below full | No curve: add a quieter dot |
| No results yet. Set by ear tunes the boost at a few volumes by ear and saves what it finds here. | No results yet. |
| Dreepy plays a song at a loud volume, then two versions at a quiet one. Press the one that sounds closer. | Plays loud, then two quiet versions. Pick the closer one. |
| Turn up the phone volume: the player cannot reach a loud volume now. | Turn up the phone volume. |
| A frequency response, as CSV or text | Frequency response: CSV or text |
| Estimated. Exact values need Follow the phone volume | Estimated. For exact, turn on Follow the phone volume |
| Max volume, the loudest your gear can play | Max volume of your gear |
| 90 dB at your volume limit is assumed | Assumes 90 dB at your volume limit |
| dB/Vrms, from the spec sheet (Kasier: 121). | dB/Vrms, from the spec sheet |
| Vrms at full volume (Dawn Pro 2, 4.4 mm: 4.1). Max volume = sensitivity + 20 log10(Vrms). | Vrms at full volume |
| dB SPL, the most the gear can reach at full volume. | dB SPL |
| Fits the bass and treble to your gear. + An estimate, it may be inaccurate. Your ears decide. | Fits bass and treble to your gear. An estimate: your ears decide. |
| Play music, set it, then take it.; Numbers you have; From the spec sheets. | removed |
| Curves: quiet to loud, grey is before. | Curves run quiet to loud. Grey: before. |
| The quietest marker is 0%. Press Measure to change it. | Always 0%. Change it with Measure. |
| This marker sets the top of the scale. | Top of the scale. |
| Default markers / Defaults | Reset markers |
| Raise it slowly to the loudest you still enjoy, not the loudest possible. | Raise slowly to the loudest you enjoy, not the loudest possible. |
| Turn it down to where you can only just hear it. | Turn down until you can just hear it. |
| Set the volume to where you want "X". | Set the volume for “X”. |
| Raise it n more: the loudest marker has to stay above the other markers / a marker cannot go any lower. | Raise n: it must stay above the other markers / lowest a marker can be. |
| Lower it n: a marker cannot go any higher / it has to be below the loudest marker. | Lower n: highest a marker can be / it must be below the loudest. |
| Estimated level: the boost works all the same. | Level is estimated. |
| The playing volume is above the slider's highest level. / The slider changes the player volume. | Playing volume is above the slider. / Slider sets the player volume. |
| Remove the profile/marker/group "X"?; Remove filter n from the group "X"?; Remove "X"?; Imported "X". | the same with “ ” and without "the profile/marker/group" |
| No table yet. Make one with Set by ear. | No table. Make one with Set by ear. |
| Pick a few songs to switch between while you tune | Add songs to compare while tuning |
| No USB DAC is connected (switch row) | Connect a USB DAC |
| Send the sound to the DAC without Android resampling, mixing or turning it down | No Android resampling, mixing or volume |
| A chosen DAC is never replaced by another one | removed |
| A chosen route that cannot be used plays the normal way | An unusable route plays the normal way |
| Send the file's samples to the DAC with none of Dreepy's processing | File samples go to the DAC unprocessed |
| The DAC's own control stays at full; the volume keys turn the sound down in the app. Dreepy's USB driver only | DAC stays at full; volume keys work in Dreepy. Its USB driver only |
| The volume keys move it too | Volume keys move it too |
| The loudness boost takes the DAC's dB as your volume. Some DACs don't change by the dB they report | Boost uses the DAC’s dB. Some DACs report it wrong |
| **Warning (on/route):** The phone's volume does nothing to this output, so songs can be far louder than you are used to. … Where Android cannot do it, Dreepy drives the DAC itself … A DAC without a volume control of its own plays at full level. A song that is playing will pause. | The phone’s volume does nothing here, so songs can be far louder than you are used to. With Android’s bit-perfect mixer, the volume keys do nothing either: set the volume on the DAC. Where Android cannot, Dreepy drives the DAC itself: the keys then move the DAC’s own volume, which starts at -20 dB. A DAC without a volume control plays at full level. A playing song will pause. |
| **Warning (DAC at full):** The DAC's own volume is set to full and Dreepy turns the sound down instead, at the level you hear now. The DAC is put back when Dreepy lets go of it. If Dreepy is force-closed or crashes, the DAC stays at full until you unplug it, and whatever plays through it then is at full level. | Dreepy sets the DAC’s own volume to full and turns the sound down itself, to the level you hear now. It puts the DAC back when it lets go. If Dreepy is force-closed or crashes, the DAC stays at full until you unplug it, and anything played through it is at full level. |
| **Warning (Pure):** Songs are no longer matched in loudness, and Dreepy cannot turn anything down: no equalizer, boost, ReplayGain, volume limit or player volume. … A song that is playing will pause. | No loudness matching, equalizer, boost, ReplayGain, volume limit or player volume: Dreepy cannot turn anything down. … A playing song will pause. |
| A 32-bit integer file is carried with 24-bit precision, Opus is always decoded at 48 kHz, and Atmos plays as a processed render. | 32-bit integer files play with 24-bit precision, Opus at 48 kHz, Atmos processed. |
| …through Dreepy's own USB driver: Android's mixer and volume are not in the way. | …through Dreepy’s USB driver. |
| The DAC reported n and is taking the sound. | removed |
| Nothing has gone out yet: play a song. / The DAC has not reported its rate back. | Play a song. / The DAC has not confirmed the rate. |
| Pure: none of Dreepy's processing applies. | Pure: no Dreepy processing. |
| Android confirmed its bit-perfect mixer: no resampling, mixing or Android volume. | Bit-perfect mixer confirmed: no Android volume. |
| Android has not confirmed the bit-perfect mixer yet: play a song. | Bit-perfect mixer not confirmed: play a song. |
| Applies to the next song you play. | Applies to the next song. |
| Applies only while the sound goes to the DAC. Right now songs are processed as usual. | Only while playing to the DAC. |
| Not for this song: an Atmos render plays processed. | Not for this song: Atmos plays processed. |
| On: equalizer, boost, …, player volume and spatial sound are skipped. | Skipped: equalizer, boost, ReplayGain, preamp, loudness, volume limit, player volume, spatial. |
| Dreepy's volume turns it down for the DAC at full, so the samples are not unchanged. | Not bit-perfect: turned down for the DAC at full. |
| This 32-bit integer file is carried with 24-bit precision: not bit-perfect. | 32-bit file at 24-bit precision: not bit-perfect. |
| This file has no integer samples of its own, so there is nothing to keep bit for bit. | This file has no integer samples to keep bit for bit. |
| This file's samples are not kept exactly. | Samples are not kept exactly. |
| The file's n-bit samples reach the DAC unchanged (bit-perfect). / …leave unchanged; the route to the DAC is not confirmed yet. | n-bit samples reach the DAC unchanged (bit-perfect). / …leave unchanged; DAC route not confirmed. |
| Add a music folder first (an empty one is fine): a sync copies into it. | Add a music folder first (it can be empty). |
| On the computer, open the Dreepy desktop app: Settings, Dreepy, Sync. Type the address and code shown here. | In Dreepy on your computer: Settings, Dreepy, Sync. Enter this address and code. |
| Keep this screen open: it stays on, and leaving it ends the connection. Both devices need the same Wi-Fi; guest networks often block this. | Keep this screen open. Use the same Wi-Fi, not a guest network. |
| Songs added one by one have no folder: the computer can copy them from the phone, and can change none of them. | Songs added one by one can only be copied from the phone. |
| Dreepy may only read "X", so the computer can copy from the phone but not to it. | The computer can’t copy to “X” yet. |
| Android asks you to choose the same folder once more. | Choose the same folder again. |
| Fix the phone to your head or headphones, then press "I'm facing straight ahead" on the computer. Keep this screen open. | Strap the phone to your head or headphones, then press “I’m facing straight ahead” on the computer. Keep this screen open. |
| Guide pages (7) | rewritten at about half the words; the volume safety section is unchanged in substance |
