# Android UI review (2026-12-24)

Done on rendered pictures of every screen, at 411x891, 360x640, turned (891x411), and with the text at 1.6x; animations on
frames taken with the test clock. Paths are under `app/src/main/java/app/dreepy/player/ui/`; "was" lines are those of commit
`d126e3d`. Nothing here ran on a phone. The graphs in the settings were not redesigned.

The rules audit before this ([UI_AUDIT.md](UI_AUDIT.md)) did no harm that was found, but two of its fixes looked rough: 48 dp
Material fields and buttons made the settings heavy, and pickers in the USB card differed from all others. Its touch sizes
and semantics are kept.

## Findings and fixes

### Consistency
- Settings were stock Material, the rest was not: three blues, outlined pills nearly invisible, black knobs, tall sliders with
  dots → one set of controls in the web version's look: `common/Kit.kt`
- Four kinds of page header, a text "‹" as back button (was sound/SettingsScreen.kt:133, sync/SyncScreen.kt:206,
  head/HeadScreen.kt:104) → `TopBar`, the same button, height and margins everywhere
- Blues `#4DA3FF`, `#6EA8FF`, `#8FB4EA` for "on" (was player/Dock.kt:228, theme/Theme.kt:26) → `Dreepy.lit`; fills are `primary` and `toggled`
- Shuffle was the main button on pages, none in lists (was library/Pages.kt:184) → Play is, everywhere, as on the web
- One icon meant queue and playlists, a menu icon meant queue elsewhere (was library/Parts.kt:106) → own icons for queue, play next, play from here
- "Tracks" and "songs" mixed → "songs"
- Confirm and name boxes had another style than the rest (was sound/Widgets.kt:95, sound/ProfileRow.kt:60) → `Dialog`

### Hierarchy and layout
- One long Sound page with everything → "Settings" with two groups; Appearance and USB DAC are pages; the USB DAC is no longer under Advanced
- Equalizer and Spatial audio opened in place, all other rows opened pages (was sound/SoundPage.kt:81) → pages; Equalizer and Volume boost keep a switch in the row
- Album page: 570 dp before the first song (was library/Pages.kt:172) → cover by screen height; beside the words in landscape
- Turned phone: mini player and tabs took a third of the height → one line
- Lists showed between and beside the floating bars → they thin out there (Root.kt:309)
- Menus did not say what they are about → cover, title and artist on top; every item has an icon
- Playlists were grey squares → first cover, as on the web
- Section titles and their buttons out of line with rows; two cards touching (was sound/Spatial.kt:151); a card's text at its edge (was sound/AbStrip.kt:59)
- Lyrics and queue cut hard at the ends → faded; theatre mode: lyrics, times and queue were set in from the title → in line; its cover was not square on a small phone (was theatre/Theatre.kt:191)
- Now Playing: the output's name was cut at 116 dp → full width. "Measuring" pushed the cover up → it shows where the format does

### Typography, colour, contrast
- Material's letter spacing on all text, also large titles; 12 sp text on 24 sp lines (was theme/Theme.kt:42) → none, and lines follow the size
- Played part of the waveform blue on any cover, near invisible on blue ones (was player/SeekBar.kt:67) → white, the rest pale
- Near-black buttons on the player's colours → a light veil. Errors there: a red that reads on colours
- The mute button always looked muted (was player/NowPlaying.kt:602) → crossed out only when muted

### Large text (1.6x)
- Cut off: times under the waveform (was player/SeekBar.kt:286), artists under grid tiles, lines in rows, the queue and theatre mode; letters of the A–Z strip
  overlapped → heights follow the text (`roomFor`); segments and list titles shrink before they are cut

### Seeking
- The waveform grew 8%, the times 10% and the thin line got thicker under the finger (was player/SeekBar.kt:243, :249): what the user had asked not to have → nothing moves but the bars

### Wording
- Explaining lines cut or shortened; units moved into their fields; "Guide" can be reached from Settings

### Speed
- The boost graph worked out 82 rounds of the core's math on the main thread at each opening and each step of a boost slider
  (was sound/BoostPlot.kt:84): 9.4 ms on the build machine, a phone needs several times that → half the rounds, off the main thread, last result kept
- The percent scale was worked out again at each use (was sound/State.kt:14) → once. The numbers over the graph → remembered
- List tiles no longer report at every scroll step whether they show

## Motion
Each one has its switch on the Animations page. Page and list slides and the sheets had none before: they do now ("Page slides",
"Menus and sheets"); the backdrop's fade goes with "Song change". All use transforms, alpha or drawing: none lays out or composes
per frame, except the list's own row moves and the scrolling of lyrics, as before.

| What | Was | Now, and why |
|---|---|---|
| Tile to Now Playing | tween, full speed from the first frame; library to 2x | a spring that starts gently and can be taken over; library to 1.5x, so less rushes past |
| Closing into the tile | tile's own title showed doubled, corners too sharp, the dark "playing" shade popped in | copies hidden to the very end, corners and shade land on the tile's (Root.kt:228, player/NowPlaying.kt:593) |
| Mini player after that | stayed away while the tile was on screen: nothing to pause with, and it came and went while scrolling | rises again each time, as in the reference's quick close |
| Now Playing without a tile on screen | a large pale cover over the list | out of the mini player's cover and back into it |
| Cover opens a page | list and page read through each other | list goes, then the page comes; right corners |
| Song change | old and new title over each other | one after the other |
| Sheets | rose over the whole screen height, so late; only the handle could be dragged | by their own height; dragged from anywhere, with the finger's speed; the shade clears with them |
| Waveform | grew under the finger | only grows in once |
| **New** Page slides | the library stood still under a page | it moves a little along |
| **New** Settings pages | cut | the page comes in from its side |
| **New** Switches | Material's | knob, segment mark and arrows glide |
| **New** Cover shrinks while paused | | 7%, a soft spring |
| **New** Long titles scroll | cut with "…" | twice, then rest |

The mini player also has a line for the song's progress (drawn only when it moves a pixel).

## Not done, and why
- The blur behind the bars and sheets stays on: its cost while scrolling cannot be measured here. "Reduce glass effects" turns it off.
- Graph labels ("dB" over "+12") touch at 1.6x text: the graphs were left alone.
- Now Playing has no fourth button for shuffle and repeat; they are in the queue, as before.
- Search shows nothing before typing.
- Strings are still in the code, not in resources.
- The A–Z strip stays 22 dp wide (see UI_AUDIT.md).

## Only a phone can tell
- Whether all this is smooth: frames were looked at as pictures, never timed. First: opening and closing Now Playing, a long grid
  flung fast, dragging a boost slider, lyrics with their faded ends, sheets over the blur.
- How the springs feel under a finger; dragging a sheet whose list scrolls; Back following the finger (Android 14 and newer).
- The marquee, the resting cover and the mini player's return over a day's use: taste.
- Real covers: contrast of the white waveform and the veiled buttons on very light ones.
- TalkBack and a keyboard on the new switches, sliders, segments and fields.
- The DAC volume slider is the new slider. The rules under it did not change; try it at low volume first.

Pictures: `screenshots/all/`. Tests that draw them: `LooksTest` (sizes and states), `MotionTest` (frames), `ScreensTest`, `PagesTest`.
