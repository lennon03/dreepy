# Next work queue

Where things stand now, and what is left: [compassionate-franklin-doufnl.md](compassionate-franklin-doufnl.md). The rules below are of the older queue.

Asked on 2026-12-13. Run by a scheduled check-in every 5 hours (it carries on after usage limits).

## Rules
- The T3 UI/UX workflow is done (merged into main as 0.9.0); start right away.
- One task at a time, one subagent per task, never in parallel. Model per task is given below
  (Sonnet unless it says Opus).
- Keep each implementation simple and easy to change later. Don't overtest: `bun run check` and
  a quick look are enough.
- Branches:
  - Task 1 (PWA) goes on `claude/pwa`, branched from `origin/main`. Merge the latest `origin/main`
    into it at the start of every check-in, so the user's changes on main reach the web version
    too. The PWA must reuse the app's code (web/, shared/), not fork it: web-only differences sit
    behind one build-time / runtime flag, so a change on main applies to desktop and web alike.
  - Tasks 2–5 run in parallel (the user asked for it), each on its own branch
    `claude/task-2-readme`, `claude/task-3-set-by-ear`, `claude/task-4-ab-queue`, `claude/task-5-brir`
    (worktrees in /home/user/wt/). When all four are pushed, merge them one by one into
    `claude/keen-mayer-foogd6`, then tick them. Task 6 goes on `claude/keen-mayer-foogd6` after that.
  - From task 7 on, everything goes on `claude/experimental` (branched from
    `claude/keen-mayer-foogd6` once task 6 is done).
- Never push to main, never open a PR. Tick each task here when it's committed and pushed.

## Up next (the user wants these real soon)
Asked on 2026-12-21.
- [x] Last.fm scrobbling from the player. It needs `LASTFM_API_KEY` and `LASTFM_API_SECRET` in Vercel (docs/guide/lyrics-lastfm.md).
- [x] Lyrics panel on the right side of the player.
- [x] Click a lyrics line to jump to that part of the song (needs lyrics with timestamps).
- [x] Spatial audio view, opened from the "Spatial" badge (plan: VISUALISER-PLAN.md). Still to check with a real spatial song: look, sync, CPU load.

## Queue
- [x] 1. (Opus, `claude/pwa`) Web version (PWA, hosted on Vercel; add the Vercel config), plus a first-launch interactive walkthrough
  of the app (both desktop and web).
  - Reads music files like a website (file picker / folder access).
  - Big warning at the start: set the DAC/amp and system volume first; if they change later,
    the config is stale. Recommend DAC/amp at 100% and system volume as high as it goes before
    too loud.
  - Web keeps the volume slider AND the gain modes (gain mode = EQ preamp; desktop gain modes are task 6, keep the code shared so it can reuse this). The gain the user
    sets as loud becomes the 100% / 90 dB reference.
- [x] 2. (Sonnet) README: at the end, link usy's Trace (https://usyless.uk/trace/) and
  https://dsp.kamikami.eu/ as related projects.
- [x] 3. (Sonnet) Set by ear rework: free mapping. Once the markers are set, the user maps freely:
  they change the volume themselves and set adjustments per group, no fixed step-by-step flow.
  The markers only show what still needs doing. Add a "Plot values" button. In Set by ear the
  volume change graph sits above the FR graph, and the volume slider is always shown (first in
  order). The "Send" button becomes "Calculate power function".
- [x] 4. (Sonnet) A/B song queue: before configuring, the user builds a queue of songs to A/B
  (say 5 are recommended). While doing config (Set by ear, EQ, Preview), these songs show up
  and the user can switch between them while listening.
- [x] 5. (Sonnet) 4-channel BRIR stereo convolution: load a 4-channel BRIR (LL, LR, RL, RR) and
  convolve the stereo signal with it, as an on/off option in the equalizer chain.
- [x] 6. (Sonnet) Desktop app gain modes: in settings, gain "High" / "Mid" / "Low" / custom.
  Starts at High = 0 dB attenuation (so e.g. Windows notifications don't come up very loud).
  Gain mode sets the EQ preamp directly. Remove the volume slider in the desktop app; keep the
  volume icon: hover shows the data, click opens gain mode. Remove sensitivity / DAC output /
  DAC volume; replace them with one "Starting gain" (max theoretical SPL from sensitivity and
  amp power), default the Kasier + Dawn 2 value (about 133 dB).
- [x] 7. (Opus, experimental branch) Improve the power function calculation and add the curve
  functions from RawAccel's guide (end of
  https://github.com/RawAccelOfficial/rawaccel/blob/master/doc/Guide.md).
- [ ] 8. (PAUSED by the user, do later; WIP on `claude/iso226-wip`) (Opus, experimental branch) Experimental ISO 226 loudness weighting (roadmap.txt), for
  read-ahead scanning, for gain, and a Chrome extension for live streams. Follow the user's two
  specs in `docs/specs/`:
  `bun_js_scan_ahead_music_loudness_handoff_spec.txt` and
  `adaptive_iso_226_chrome_extension_handoff_spec.txt`.
- [x] 9. (orchestrator, after task 8) Put task 7 (boost curve types + new fit, commit e262116 on
  `claude/experimental`) into `main` (the user asked for this explicitly: cherry-pick onto main,
  resolve conflicts, check, push main) and into the web app (`claude/pwa` merges main), then
  redeploy the web app to Vercel.
- [x] 10. (Sonnet, after 9) Desktop app (exe) gets the web version's level logic: Make it loud
  calibration, Flat at set by it, % where 100% = Flat at minus the gain's safety cut, the loudness
  taper. Same as web except: the app can read the system volume, so the system volume is the
  volume control (shown where the volume toggle is), and there is no volume slider in the player
  bar. Gear rows (starting gain / sensitivity) go as on web.
- [x] 11. (Sonnet, after 10) Gain gauges: at the bottom right of the app, a row of small vertical
  gauges, one per volume group (bass, treble...), in the group's colour, showing how much gain is
  being applied by that group right now (live, from the current level), so the user sees at a
  glance whether a lot of bass is being added or a little. Hover shows the group name and dB.
  Desktop and web.
- [x] (done) Web: no system volume warning row (the browser can't read the system volume).
