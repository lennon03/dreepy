# UI parity with Hummingbird

Source: hummingbird-player/hummingbird, commit 1d7542a. Paths are relative to its repository root. One source px is one CSS px.
The app never sets a rem size, so gpui's default of 16 px applies: `text_xs` 12, `text_sm` 14, `text_base` 16, `rounded_lg` 8. Default line height is 1.618. All boxes are border-box.

## Theme (src/ui/theme.rs, default theme)

| Use | Source |
|---|---|
| Frame / panel / secondary / tertiary | #010102 / #121213 / #242425 / #303032 |
| Border / inner border | #282829AC / #545459AC |
| Text / secondary / disabled | #F1F2F4 / #B1B3B9 / #676771 |
| Nav button hover / active / pressed | #35353E / #121214 / #242425 |
| Rows: alternate / hover / active / current / selected / selected alternate | #18181A / #2A2A2E / #232324 / #1F1F21 / #1B294A / #1F2E51 |
| Playback button hover / active / toggled / repeat one | #35353E / #0A0A0B / #507FC4 / #63C58D |
| Primary button, hover, active, text | #3766AD, #457BCC, #2E5999, #E0E7F7 |
| Secondary button, hover, active, text | #303032, #43434D, #232326, #DDDEEC |
| Danger button, hover, active, text | #722222, #942424, #431212, #E9D4D4 |
| Slider fill / track | #3766AD / #302F35 |
| Elevated background / border | #1A1A1B / #2A2B2D |
| EQ grid / curve / fill / band curve / dot / selected dot | #303032 / #3766AD / #5A85C54F / #7D8699 / #A0A1AD / #3766AD |
| Modal overlay / text box / checkbox | #0000007A / #303032 / #303032 |

## Parts

| Part | Source | Values |
|---|---|---|
| Font | src/ui/app.rs, assets/fonts | Inter, tabular digits (`tnum`) |
| Frame | src/ui/components/window_chrome.rs:158, constants.rs:6-17 | padding 6, panel gap 6, panel radius 6 |
| App layout | src/ui/app.rs:90 | main row, then 60 px controls row |
| Widths | src/settings/storage.rs:12-17 | sidebar 225, queue 275, controls left 275, right 220 (250 here, for one more button) |
| Sidebar | src/ui/library/sidebar.rs:109 | padding 6, gap 2, search wrapper #242425 radius 6, 6 below |
| Sidebar item | src/ui/components/sidebar.rs:122 | 34 high, padding 7/9, border 1, radius 4, 14/18 px weight 600, icon 18, gap 6, active #242425 |
| Sidebar separator | src/ui/components/sidebar.rs:255 | 1 px, margin 4 |
| Playlist item | src/ui/library/sidebar/playlists.rs:45,292 | 55 high (34 + 18 + 2 + border), count 12 px #B1B3B9, star or playlist icon |
| New Playlist | src/ui/library/sidebar/playlists.rs | plus item, popover at the right, min width 250, gap 6, Cancel + Create |
| Sidebar footer | src/ui/library/sidebar.rs | toggle 36x34, count 12 px, 6 from right and bottom |
| Collapsed sidebar | src/ui/library/sidebar.rs:14 | 52 wide, items 36x34, label flyout |
| Nav button | src/ui/components/nav_button.rs:37 | 28x28, radius 4, icon 16, disabled opacity .35 |
| View header | src/ui/library/library_view_header.rs:64 | padding 10, gap 6, border-bottom 1, title 18/28 weight 600, 49 high; button groups #242425 radius 6 |
| Forward button | src/ui/library/nav_buttons.rs:23-40 | appears over the title while the back group is hovered, 32 wide |
| List / grid switch | src/ui/library/table_view_header.rs:55 | two nav buttons in one group, the chosen one filled icon and #242425 |
| Album grid | src/ui/components/uniform_grid.rs:10-12,125; table.rs:855 | min item 192, gap 0, padding 4, item height = width + 50 |
| Grid tile | src/ui/components/table/grid_item.rs:121 | padding 8, radius 8, art radius 6, title 14 px bold 8 below the art, artist 12 px, hover #35353E, active #121214 |
| Table header | src/ui/components/table.rs:706, table/table_column_header.rs:24 | 30 + 1 border, 14 px weight 600, sort icon 14, click toggles direction |
| Table columns | src/library/types/table.rs, table/table_data.rs:33-40 | max width 1000, image column 43, resize handle 6, min 50; albums 300/200/125/100/100, tracks 75/350/250/225/100, artists 400/150/150 |
| Table row | src/ui/components/table/table_item.rs:151, cell_strip.rs:10-13 | 36 high, art 22 radius 3, 14 px, cell padding 12 (8 after art) |
| Album detail | src/ui/library/release_view.rs:48,279 | art 140 radius 10 margin 12, artist 15 px, title 40/44 weight 800, buttons gap 10, summary 14 px right |
| Track row | src/ui/library/track_listing/track_item.rs | 39 high, padding 6/12, title 16 px weight 600, star 14, time column 60 with left border |
| Album footer | src/ui/library/release_view.rs:520 | border-top, 14 px #B1B3B9, "Released YYYY" |
| Artist detail | src/ui/library/artist_detail_view.rs:658-1169 | name 40/44 weight 800, section titles 18 px bold, album grid |
| Playlist detail | src/ui/library/playlist_view.rs:61,705 | icon box 132 radius 8 with 100 px icon, title 40/44, rows 40 |
| Play / Shuffle buttons | src/ui/components/playback_controls.rs:68, button.rs | padding 7/12, 14/14 px, gap 8, radius 6, icon 16 |
| Queue | src/ui/queue.rs:65,214,815 | rows 60, padding 12/14, gap 11, art 36 radius 4, title 15/16 bold, artist 14 px, time mm:ss; click selects, double click plays, drag moves |
| Bottom bar, left | src/ui/controls.rs:354 | art 36 radius 4, margin 12, gap 10, title 15/16 bold, artist 14 px, star 14 |
| Bottom bar, play buttons | src/ui/controls.rs:644 | shuffle and repeat 28x25 icon 14, previous 30x28, play 32x28, next 30x28, icon 16, 5 from top |
| Bottom bar, scrubber | src/ui/controls.rs:940, components/slider.rs | padding 13, times 15 px weight 600, remaining time at right, bar 6 high radius 3, no thumb |
| Bottom bar, right | src/ui/controls.rs:1114 | padding 18, volume 25x25 icon 14, slider 6 high, equalizer, divider 1x24, queue |
| Volume tooltip | src/ui/components/volume_tooltip.rs:20 | elevated, radius 6, 14 px #B1B3B9, padding 4/8/5 |
| Button | src/ui/components/button.rs | small 4/6 12 px, regular 6/8, large 7/12; radius 6, shadow; minimal = no fill until hover |
| Segmented control | src/ui/components/segmented_control.rs:82 | padding 2, gap 2, border 1, radius 6; segments 12 px radius 4, chosen #3766AD |
| Menu | src/ui/components/menu.rs:14-24,91,431 | min width 200, padding 2, radius 6, item 14/17.6 px, padding 4/5, icon 18 + 7 gap, hover #35353E |
| Popover, text box | src/ui/components/popover.rs:96, textbox.rs:111 | padding 6, radius 6; box 14/14 px, padding 6/8 |
| Modal | src/ui/components/modal.rs:55 | overlay #0000007A, radius 8 |
| Search | src/ui/search.rs:80, components/palette.rs:165, palette/finder.rs:571 | 550x500, input 44 high weight 600, 8 gap, results radius 8, groups 12 px, arrows and Enter |
| Scrollbar | src/ui/components/scrollbar.rs | 4 wide, 10 on hover, radius 5, #686871, min thumb 20 |
| Settings window | src/ui/settings.rs:74,278, window_header.rs:76,154 | 1024x700, padding 6, title row 30, close 30x30 red on hover, sidebar 225 padding 8, content radius 6 padding 16. Here: Library settings is a tab, not a window |
| Section header | src/ui/components/section_header.rs:36 | title 18 px bold in a 30 row, subtitle 14 px |
| Label, checkbox | src/ui/components/label.rs:50, checkbox.rs:23 | 15 px with 14 px subtext; box 20 radius 4 |
| Equalizer header | src/ui/settings/equalizer.rs:35 | padding 16, power button (no Reset any more), gap 8 |
| EQ graph | src/ui/equalizer/graph.rs:29-39,348, mapping.rs:6-10 | full bleed #242425, 20 Hz to 20 kHz log, +-30 dB, grid every 6 dB, labels 12 px, curve 2 px |
| EQ handles | src/ui/equalizer/graph.rs | radius 8, ring 1.5, hover ring 11, hit 16, curve hit 8; click adds, drag moves (Shift fine), wheel Q x1.08, right click deletes, readout pill above |
| Band editor | src/ui/equalizer/band_editor.rs:96 | 260 wide, padding 10, gap 10, under the handle by 10, 8 from the edges, delete 12 px icon, "Band N" |
| Knob | src/ui/components/knob.rs:16-29 | 56x88, arc radius 17.5, 270 degrees, 200 px per full turn, wheel 1 %, right click default, double click types |

## Theatre mode

From commit 9affb90. `web/player/theatre/layout.ts` is `compute_layout` with the same numbers.

| Part | Source | Values |
|---|---|---|
| Layout | src/ui/theater.rs:47-224 | window less 6 each side; one column under 3:4 or 760 wide, two up to 3:2 or under 1100, else three; padding 28 (20 under 520 wide or 420 high); art 160 to 560, else a 56 thumbnail row; playback column at least 300; three columns: 32% (300-560), lyrics, 26% (280-480); two: panels 42% of the width (300-560); gaps 32, 16 |
| Title row | src/ui/theater.rs:636-690, window_header.rs:51 | 30 high, mark 18, exit button; right: Album art (one column), Lyrics, Queue, gap 4, lit #507FC4 |
| Switches | src/ui/models.rs:503 | queue off, lyrics on, their own, kept while the app runs |
| Art | src/ui/theater/track.rs | radius 2.5% (5 to 12), #313135, note icon 30% without a cover, click goes to the album |
| Title, artist | src/ui/theater/track.rs | 22 bold over 17 (16 over 14 in the thumbnail row), line 1.3, one line, star 34 |
| Controls | src/ui/theater/playback.rs | rows 60, 34, 64, 34, gap 10; sliders 6 high on the text colour at .18 and .85; times 13 semibold `mm:ss`, `-mm:ss` at right; buttons 34/18, 48/26, 64/36, gap 14, hover #ACACEC20 |
| Colour | managed_image.rs:500-604, theater/background.rs | the cover's main hue, lightness .13 to .24, saturation at most .55, #121213 without; fades 450 ms |
| Queue | src/ui/queue.rs (flat) | no header, rows 60, radius 6, washes of the text colour .08 .10 .14 .18, 64 px edge fades |
| Lyrics | src/ui/lyrics.rs (flat, scale 1.4) | 30.8/33.6 bold, now 35/37 weight 800, nothing dimmed as past, 88% wide until lit, 180 ms, follows again after 2 s |
| Ways in | info_section.rs, assets/keybinds.json | the song's right-click menu, a key |
| Ways out | src/ui/theater.rs | the exit button, the key, Escape, going anywhere in the library |

Different in the browser: the key is Alt+T (Ctrl+T is a new tab); it also has a button in the player bar (beside the title on a phone); it asks for full screen, and leaving that or Back leaves theatre mode; the menu has no "Show in file manager"; the seek bar seeks on release, as in the player bar; no "Stop after current" and no double click to full volume (Dreepy has neither); no volume in bit-perfect; the lines about measuring loudness and the volume limit are shown, as they are in the player bar.

## Left out or different on purpose

- File, Edit and other menus, Files, Services, Interface, Update, lyrics, label column, filters and filter types, per-band power: the app has no such feature.
- The window frame is drawn by Edge, so the page starts 6 px from the top and has no title row.
- Compensate: the clip cut is always on here.
- Double click on the volume slider does not reset it to 100 %: with the DAC at full output that would be dangerously loud.
- The bottom bar's equalizer button opens the Equalizer tab, and a gear button next to it opens the Main settings tab, instead of the ReplayGain popover, which is in Settings, Playback.
- Rows are selected one at a time; there is no multi-selection.
- EQ handles of volume groups use the group's colour. They show the gain at full boost, the curve shows what is applied now.
