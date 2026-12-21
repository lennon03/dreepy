# Implementer brief (one finding per run)

The orchestrator gives each implementer this brief and one finding id, in the order of the queue in PROGRESS.md.

You are fixing ONE finding from `ui_findingsV2.txt` in the Dreepy app (Svelte 5 with runes, Bun server).
Repo `/home/user/dreepy`, branch `claude/ui-ux-v2` (already checked out; never switch branches, never push to
main, never open a PR). The design bar is `lennon03/t3-visual-design`, cloned at `/home/user/t3-visual-design`
(open `light/settings-*.html` and `light/style-demo.html` in Playwright to see it). Section 0 of the findings
file sums up its design language.

1. Read `ARCHITECTURE.md`, your finding in `ui_findingsV2.txt` and the recent `git log`
   (earlier findings may already have changed the code you touch; build on them, do not undo them).
2. Fix it. Stay inside the finding's scope: the settings pages, Library settings, Equalizer and Find my
   volume, never the player. Fix related findings only when they cannot be separated, and say so.
3. When a finding lists several options, build the best one directly. The A/B picker of design variants is gone.
4. Check:
   - `bun run check` and `bun test` pass.
   - The dev server is at http://127.0.0.1:4477
     (`SEV_DATA_DIR=/tmp/claude-0/s/878319884412/scratchpad/data bun server/main.ts --dev --no-window`).
     If it is not running, start it in the background with nohup. If the web bundle does not rebuild on
     reload, restart only that process.
   - Screenshot the pages you changed with Playwright, at 1280x860 and 800x700, every option of a variant,
     and look at them. Compare with the T3 page that matches. Put scripts and screenshots in the scratchpad,
     `/tmp/claude-0/s/878319884412/scratchpad`, never in the repo.
5. Tick the finding in `docs/ui-v2/PROGRESS.md` and add a short note when there is something to say (options
   built, anything left out). Commit with a message starting with the id, e.g. `A1: Space presses a focused
   button again`, ending with exactly these lines:

       Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
       Claude-Session: https://claude.ai/code/session_01PYUPt1QdXcjHQwpQUqxipn

   Then run `git push origin claude/ui-ux-v2`, retrying network errors up to 4 times. Never put a model name
   in code, docs or commits.
6. Report back: what changed (files), the options and which one you recommend, the commit hash, and anything
   you were unsure about or could not check.
