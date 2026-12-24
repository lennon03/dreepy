# Animation ideas (build list, everything except settings)

From the current screenshots and a read of `ui/` (nothing was built or timed; costs and risks are estimates). Not repeated here:
the grid <-> Now Playing transition, its closing toggle, the density zoom, the album-tinted background (`docs/next/ANIMATIONS.md`).

**Already moving:** pages and lists slide, search fades up, sheets rise and drag, Now Playing follows the finger, page titles fade
into the top bar, list rows move on a sort (`animateItem`), the backdrop crossfades, lyrics scroll.
**Still jumping:** song changes, lyrics / queue / cover in Now Playing, every icon and pill state, presses (ripple only), the
selection bar, the message box, queue rows, the fast-scroll handle and bubble.

## Shared rules
- One `Motion` holder, provided like `LocalPace`: a flag per toggle, and `still` (system animator scale 0). Off or still = the end state at once, unless an item says otherwise. "Fast animations" halves tweens through `ms()`; for springs, multiply stiffness by 4.
- Easing: **out** = `CubicBezierEasing(.22f, 1f, .36f, 1f)` (the web app's). **snap** = spring, damping 1, stiffness 500. **pop** = spring, damping .6, stiffness 520.
- Read animated values inside `graphicsLayer {}` or a draw block, never in composition. Animate only on a change, not on first composition: rows scrolling in must stay still.
- A new touch takes over from the current value. State changes at once; only the picture lags. Test tags and semantics stay on the real element, not on a leaving copy.
- Cost: S = under an hour or so of a developer's work, M = around half a day, L = a day or more.

## Build first

### 1. Swipe the cover to change song. Toggle: "Swipe between songs"
- **Where:** Now Playing's cover (art mode); the mini player's cover and text.
- **Moves:** the cover's translationX follows the finger 1:1, alpha to .4 and scale to .92 at one cover width. On release the old one leaves that way and the new one enters from the other side.
- **Timing:** release past 35% of the width or 600 dp/s; snap spring with the finger's velocity. Otherwise it springs back.
- **Finger:** yes, horizontal slop only; vertical stays the sheet's. Left = next, right = previous. In the mini player only cover and text move.
- **Cost / risk:** M. Shuffle does not tell which song is next, so never show a neighbour under the finger: bring it in after `state.current` changes. `prev()` after 3 s only restarts the song, and `next()` can end the queue: if the id has not changed within about 300 ms, spring back.
- **Reduced motion:** the swipe still works; the cover does not move and the song swaps at the release.

### 2. Songs change with a direction. Toggle: "Song change"
- **Where:** cover, title and artist in Now Playing, its compact header and the mini player; for buttons, headset keys and the natural end of a song.
- **Moves:** old cover to -24% x, scale .92, alpha 0; new one from +24%, .92, 0. Mirrored for previous. Title and artist: 16 dp and a fade, text 40 ms behind. In the mini player 12 dp, no scale.
- **Timing:** 280 ms out; the text 200 ms.
- **Cost / risk:** M. Shares item 1's layer: build them together. `AnimatedContent` keyed on song id, not on `PlayerState`, which changes often. Direction: previous if the user asked for it, otherwise next. When skipping fast, drop the running one. Hold the old cover until the new bitmap is there (up to 100 ms) or it flashes grey. Only the settled cover may be the shared element of the reference transition.
- **Reduced motion:** swap at once.

### 3. Lyrics, queue and cover trade places. Toggle: "Player panels"
- **Where:** Now Playing's foot buttons, the swipe up to the queue, the tap on the small cover.
- **Moves:** the big cover shrinks into the 56 dp header cover (translate and scale, top-left origin, as with `miniArt`); title and artist crossfade between their two places. The panel fades in rising 24 dp. Lyrics <-> queue: header still, panels crossfade with 16 dp of x.
- **Timing:** 300 ms out; the panel starts at 80 ms; closing 240 ms.
- **Finger:** first version no. Later: the swipe up drives it over 240 dp, settling with snap.
- **Cost / risk:** L. Best payoff inside Now Playing. Three owners would want the cover's transform (sheet, reference transition, this): keep one cover drawn above the page with a single "from rect, to rect, progress". Start after the reference transition lands. The controls below shift as the volume row leaves in queue mode: move them by translationY from old to new place.
- **Reduced motion:** swap at once.

### 4. Buttons give under the finger. Toggle: "Press feedback"
- **Where:** `IconBtn`, `CircBtn`, `WideBtn`, tabs, `Pill`, `Foot`; covers in grids; rows only slightly.
- **Moves:** scale to .94 for buttons, .97 for wide ones and grid tiles, .985 for rows.
- **Timing:** down 80 ms (rows and tiles after 50 ms, so a scroll does not twitch them); up with pop.
- **Cost / risk:** S. One `Modifier.press(interactionSource)` in `common`, the source shared with `clickable`. Create the animation lazily on first press: every row would otherwise carry one. Same feel as `pressFeedback` on the web. `Ui.kt` is shared, so settings buttons get it too, which is good.
- **Reduced motion:** the ripple stays, no scale.

### 5. Play and pause morph. Toggle: "Icon changes"
- **Where:** Now Playing, mini player, a page's Play button.
- **Moves:** the old icon goes to scale .6, alpha 0; the new comes from .6 to 1. Previous / next: the icon nudges 6 dp its way and returns.
- **Timing:** 160 ms out, overlapping; nudge 90 ms out and pop back.
- **Cost / risk:** S. A small `SwapIcon(icon)` around `Icon`. True path morphing is not worth it. The label must change at once.
- **Reduced motion:** swap at once.

### 6. The star. Toggle: "Like"
- **Where:** Now Playing's star, its compact header, an album page's star.
- **Moves:** liking: filled star scales 0.5 -> 1.2 -> 1 over the fading outline, with one ring scaling 1 -> 1.7 as it fades out. Unliking: the fill shrinks to .6 and fades.
- **Timing:** star with pop, ring 320 ms out; unlike 140 ms. Add a light haptic tick on like only.
- **Cost / risk:** S. Play it on the tap, not when `liked` changes: a song change would fire it. The ring draws outside the button's clip.
- **Reduced motion:** swap at once, keep the haptic.

### 7. The tab bar's pill slides. Toggle: "Tab bar"
- **Where:** the bottom bar.
- **Moves:** one shared pill slides to the chosen tab (translationX); icon tints crossfade; the chosen icon scales 1 -> 1.08 -> 1. With no tab chosen the pill fades where it is.
- **Timing:** spring, damping .85, stiffness 500; tints 160 ms.
- **Cost / risk:** S. Pill behind the row, position from the tab index and measured width. The bar itself stays still, as in the reference.
- **Reduced motion:** the pill jumps.

## Then

### 8. A cover opens its page. Toggle: "Covers open pages"
- **Where:** album, artist and playlist rows or tiles -> their page, and back; search results too.
- **Moves:** the tapped cover travels and grows into the 240 dp header cover. The page fades in around it; its name and buttons rise 16 dp; the list behind fades to .4.
- **Timing:** 320 ms out; back 260 ms.
- **Finger:** the system back gesture can drive it (item 9).
- **Cost / risk:** L. Library and page are separate layers in `Root.kt`, so one `SharedTransitionLayout` must wrap both; else a cover drawn on top between two rects. Reuse the reference transition's machinery and do not write a second one. Circles need an animated corner. Tapped tile gone, or page scrolled past its header: use today's slide.
- **Reduced motion:** the page appears at once.

### 9. Back follows the finger. Toggle: "Back gesture"
- **Where:** detail pages, search, Now Playing, sheets.
- **Moves:** page: x up to 20% of the width, scale to .92; the list below comes from alpha .6 to 1. Search the same. Now Playing: drives `sheet.p` from 1 to about .8. Sheets: down up to 15%. Finishing continues into the normal exit.
- **Timing:** finger-driven; cancelled = snap back; finished = 200 ms out.
- **Cost / risk:** M to L. `PredictiveBackHandler`; progress only comes on Android 14+ (older: today's behaviour). `AnimatedContent` has to become seekable, and handlers registered in Root, search and sheets must keep their order. Start with Now Playing alone: it already has a progress value.
- **Reduced motion:** plain back.

### 10. Queue rows leave and close up. Toggle: "Queue and playlist rows"
- **Where:** the queue, a playlist being edited.
- **Moves:** a removed row fades and slides 48 dp left; the rest move up. A row dropped after a drag glides the last few dp into its slot; while dragging it scales to 1.02 and neighbours spring aside instead of jumping.
- **Timing:** leave 160 ms; moves with snap; neighbours damping 1, stiffness 600.
- **Finger:** the dragged row already does; keep that 1:1.
- **Cost / risk:** M. Queue keys contain the index (`c${index}:${id}`), so every row changes identity after a removal: key by song id plus its occurrence number first. After a drop, turn placement animation off for that frame or rows move twice. `scrollToItem` on a song change must not fight it.
- **Reduced motion:** rows jump; the dragged row still follows the finger.

### 11. Lyrics breathe with the song. Toggle: "Lyrics"
- **Where:** synced lyrics.
- **Moves:** the current line scales .96 -> 1 (left origin) and goes to full alpha; passed and coming lines fade to .25 / .44. The scroll to the next line eases instead of using the default spring. A tapped line lights at once.
- **Timing:** line 260 ms; scroll 420 ms out.
- **Cost / risk:** S to M. Keep the text white and animate the layer's alpha, not the text colour. Lay out at full size and scale down, so lines never rewrap. Only lines whose state changes animate. Keep the 4 s hold after a touch.
- **Reduced motion:** colours swap and the list jumps to the line.

### 12. Selecting. Toggle: "Selection"
- **Where:** all lists, the selection bar.
- **Moves:** the bar rises 100% of its height plus its gap from behind the mini player, and falls back. Marks scale in from .5; the check pops on a pick; a picked grid tile's cover shrinks to .92.
- **Timing:** bar 220 ms out, away 160 ms; marks 140 ms; check with pop.
- **Cost / risk:** S to M. `SelectionBar` returns early when nothing is selected: keep the last count while it leaves, and make it untouchable then. It is used in three places (library, page, search). Marks animate only on rows already on screen, all together, no stagger.
- **Reduced motion:** appear and vanish at once.

### 13. Something went to the queue. Toggle: "Added to queue"
- **Where:** "Add to queue", "Play next", the selection bar's queue button, Add songs.
- **Moves:** the queue tab's icon hops up 5 dp and back and a small dot fades in beside it for 1 s. In Add songs, + turns 90 degrees and becomes the check.
- **Timing:** hop 120 ms and pop; the + 180 ms.
- **Cost / risk:** S. Now nothing confirms the action, so this is useful as well as pretty. One counter in `Nav`, raised by the actions. No cover flying across the screen: it needs an overlay and crosses the sheet as it closes.
- **Reduced motion:** the dot only, no movement; check swaps.

## Small ones

### 14. Fast scroll and letters. Toggle: "Scroll bubble"
- Handle fades in 120 ms, out 240 ms. The bubble scales from .8 at its right edge with a fade (140 ms) and leaves in 100 ms; the text never animates. The letter bubble, now fixed mid-screen, follows the finger's height.
- S. Position through a layer, not layout. **Reduced motion:** no scale or fade; the following stays.

### 15. The waveform arrives. Toggle: "Waveform"
- When a song's levels come in, the bars grow from the plain track, middle outwards: scaleY 0 -> 1 per bar, 8 ms apart, 260 ms out. While scrubbing, the whole waveform goes to scaleY 1.08 and the times to scale 1.1 (140 ms), back with snap.
- S to M. In the existing `Canvas`: one progress float, bar height times its share. Not on a reopen with the levels already there. **Reduced motion:** bars appear.

### 16. Pills and chips. Toggle: "Icon changes" (shared with 5)
- Shuffle, repeat, lyrics, queue and search chips: the light fill fades in while scaling .9 -> 1, 140 ms; repeat's icon swaps as in 5; shuffle's icon nudges once.
- S. Draw the fill as its own layer behind the icon. A chip's check changes its width: let the width jump. **Reduced motion:** swap.

### 17. Search results settle. Toggle: "Search results"
- The first results after an empty field fade up 8 dp, 160 ms, as one block; a filter change crossfades 120 ms. **Never** per keystroke or per row: typing must feel instant.
- S. **Reduced motion:** appear.

### 18. Covers fade in when read. Toggle: "Covers fade in"
- Only a cover that was not in memory: alpha 0 -> 1 over the grey tile, 140 ms.
- S, but the riskiest for smoothness: it runs during fast scrolling on every tile. Skip while a list flings, and check on a long grid. If a frame drops, leave it out. **Reduced motion:** appear.

### 19. Messages and the empty library. Toggle: "Messages"
- The error box over the mini player rises 12 dp with a fade (200 ms out) and leaves in 140 ms. "No music yet." and its button fade up 12 dp once. In a menu, "press again to confirm" shakes 4 dp, twice, 200 ms.
- S. `nav.message` goes null at once: keep the text while it leaves. The dock's measured height changes with the box: let it jump once, unanimated. **Reduced motion:** appear.

## Left out on purpose
- Staggered list rows, parallax headers, a spinning cover, an endlessly moving equaliser on the playing row, blur transitions: they slow the app down, cost battery, or need more than transforms and opacity.
- A second look for page slides: today's are fine; the web app's quarter-step recede can come with item 9.

## Order and overlap
1. Groundwork: `Motion`, easings, the toggles' page. Then 4, 5, 6, 7, 16 (small, separate files, no conflict with the reference work).
2. 1 + 2 together, then 11 and 15.
3. After the reference transition is in: 3, then 8 with the same machinery, then 9.
4. 10, 12, 13, 14, 17, 19 in any order. 18 last, and only if it measures clean.

`NowPlaying.kt` is touched by 1, 2, 3, 5, 6, 16 and the reference work: one agent at a time in that file. Toggles default to on, except 18.
