# Android animations (user request, 2026-12-24)

## What the user asked
1. Implement the transition in their reference recording (grid <-> Now Playing).
2. The "get out" (closing) of that reference has a toggle. With the old behaviour, the bottom mini player should draw out of the bottom of the screen with a nice animation.
3. An animation for zoom in and out (the library's grid/list density).
4. An option for the pure black background to be tinted by the album's colour.
5. An **Opus 5.6, medium effort** subagent gets app screenshots and thinks of animations for everything except settings.
6. **Sonnet 5.6, medium effort** subagents implement all of those ways of animating, each with a toggle in the app.

## The reference, read from the recording (frames are not committed: public repo)
Portrait 1080x2400, a 4-column cover grid, the playing song's tile marked, mini player above an icon tab bar.

**Open** (about 300 ms, ease-out)
- The playing tile's cover grows and travels into the Now Playing cover (one shared element); its title and artist travel and grow into the Now Playing title and artist.
- The library behind scales up around that tile (to about 2x) and fades out.
- Transport, waveform and buttons fade in, settling from slightly smaller. The mini player fades where it is. The tab bar does not move.

**Close** (same shared element, reversed)
- Cover and text shrink back into the playing tile; Now Playing's controls fade out.
- The library fades in while growing from about 0.8x to 1x.
- The background goes from the album-colour gradient to the library's darker tint.
- Seen twice: once quick (about 200 ms), after which the mini player rises from behind the tab bar (about 200 ms); once slow (about 1.7 s, decelerating, probably following a finger drag) ending with **no mini player**. Make the close follow the finger and finish with a spring.

**Second open** (from the grid without mini player, about 600 ms): the library shrinks to about 0.85x while fading, instead of zooming in.

## Reading of the toggle (tell the user; easy to change)
Toggle on: close goes back into the tile as above, no mini player. Toggle off: today's behaviour, with the mini player sliding up out of the bottom edge (and down when it leaves).

## Rules
- Every animation has its own toggle, in one place; reduced motion turns them all off; "Fast animations" still applies.
- Animate transforms and opacity only; check the release build for dropped frames on a long grid.
- If the playing song is not on screen or not in this list, fall back to a plain fade and slide.
