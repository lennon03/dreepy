# UI/UX V2 workflow: progress

Branch: `claude/ui-ux-v2` (all work goes here).
Scope: Library settings, Equalizer (Preview, EQ, Set by ear), Main settings, Find my volume. Not the player.

## Phases
- [ ] 1. Review: write `ui_findingsV2.txt` (repo root), benchmarked against t3-visual-design
- [ ] 2. A/B switch: dev-only variant picker so each finding's options can be flipped live
- [ ] 3. Implement findings one by one (Opus implementer subagent per finding), options A/B/C behind the picker
- [ ] 4. Final pass: check, screenshots, summary for the human

## Findings done (phase 3)
(none yet)

## Notes for the next run
- Run app: `SEV_DATA_DIR=<scratch>/data bun server/main.ts --dev --no-window` (port 4477), add a folder of generated wavs.
