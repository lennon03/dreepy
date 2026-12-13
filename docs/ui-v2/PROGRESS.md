# UI/UX V2 workflow: progress

Branch: `claude/ui-ux-v2` (all work goes here).
Scope: Library settings, Equalizer (Preview, EQ, Set by ear), Main settings, Find my volume. Not the player.

## Phases
- [x] 1. Review: write `ui_findingsV2.txt` (repo root), benchmarked against t3-visual-design
- [x] 2. A/B switch: dev-only variant picker so each finding's options can be flipped live
- [ ] 3. Implement findings one by one (implementer subagent per finding), options A/B/C behind the picker
- [ ] 4. Final pass: check, screenshots, summary for the human

## Findings queue (phase 3), in order. Tick each when committed and pushed.
Ids are from ui_findingsV2.txt. "(A/B)" = build every option behind the variant picker.
- [x] A1 (Decided: A won (only after Tab). A/B: A = only after Tab, recommended, since Chromium also treats a mouse-clicked button as :focus-visible once a key is pressed, so plain B would make Space re-press the last clicked button, e.g. Next in the player bar; B = always, as the finding says)
- [x] A2 (no switch. Confirm dialog is a native modal `<dialog>`, Cancel focused, Tab wraps; menus focus the checked or first item when opened with the keyboard, the menu box itself when opened with the mouse; arrows, Home / End, first letter, Tab closes. Focus goes back to the opener only after a keyboard close, so after a mouse click Space still plays / pauses (A1). The change is in the shared `Overlays.svelte`, so player menus get it too; the player's playlist-name popover is not trapped, left out as player scope)
- [x] S3 (no switch. `LevelSlider` and `LevelScale` take the wheel only while focus is inside them (thumb or -/+ clicked, or reached with Tab); otherwise the wheel scrolls the page. Covers Find my volume, Measure (Markers), Set by ear and the Preview level. Left as is: EQ `Knob` still takes the wheel on hover (not named in S3; knobs are small and a wheel over them is usually meant), and the EQ graph only on a dot or a selected band)
- [x] S4 (no switch. Escape on a settings page first stops the flow that runs: a marker measurement (Cancel), Find my volume (Cancel), Set by ear (Stop for now, the draft is kept); the next Escape leaves the page. One handler, `nav.escape()`, for the three pages; flows register their stop with `nav.stopWith()`. Escape now also works while a slider or a check box has focus (text fields and drop-downs still keep it). Left as is: after the stop, focus falls back to the page body)
- [x] S1 (no switch. On the Result step, Done is shown only once the result is saved; before that the button is Discard and asks first (the shared confirm dialog). Left for S2: after a save, new edits still count as saved, so Done then drops those edits; S2 adds the "not saved" state that will bring Discard back)
- [x] S2 (no switch. The Result step compares the draft with the saved result: when they differ it says "Changes not saved" (yellow), Save changes is the primary button and Discard (asks, "Discard changes") replaces Done; the old EarCard is hidden then, as it shows the old gains. The Save buttons on the steps also read Save changes then. Saving again or setting the gains back to the saved ones brings back Saved and Done)
- [x] A4 (no switch. theme.css: `--text-off` #8f8f9b (5.9:1 on --bg1), new `--placeholder` #9898a4 for input hints (4.6:1 on the --bg3 field, where --text-off would be 4.1), `--eq-off` #7c7c8e (4.6:1). Disabled and switched-off parts are 60% opacity of their normal colour everywhere in scope (`.btn`, add / undo / redo / gain slider in EQ, Set by ear chips, off gear rows, EQ card, Power field, EQ editor when off). Marker names under the level slider: 12 px, full opacity (rows and spacing adjusted), underline on hover. Player: only the shared tokens and `.btn:disabled` change (e.g. Queue Clear, Search placeholder, off icons in tables, the Target line); `.nav-btn:disabled` .35 left as player style)
- [x] A5 (no switch. theme.css: one focus ring for every control, 2 px `--toggled` with a 2 px gap (4.6:1 on --bg1); the old inset 1 px outline and the input border-only focus are gone, so a clicked text field also shows the ring, as in T3. Range thumbs (level scale, level slider, EQ band gain) get the same ring as a box-shadow on the thumb instead of the faint 35% glow. No cutting: the EQ group and band scrollers got 4 px of room, the EQ work area and the shared Scroll view `scroll-padding-block: 8px` so focus scrolls leave room. Player: only two lines, the sidebar rows draw the ring inside (`SidebarItem.svelte`, else the list cuts it) and the Scroll padding; the hidden Graph tab draws it inside too)
- [x] G8 (Decided: B won (softer 2:1 edges, now the base tokens in `:root`). A/B: A = 3:1 edges, recommended; B = softer 2:1. New tokens in theme.css: `--control-border` on `.input`, `select.input`, an empty `.check`, the Seg toggle groups, the EQ band boxes / type picker and the Set by ear chips; `--range-track` for the level scale, level slider, EQ band gain sliders and knob arcs; `--line` for card edges and dividers in scope. `--border` / `--track` are unchanged, so the player keeps its look except its one `.input` (playlist name popover). Inputs inside a bordered box (EQ band Freq / Q, group bands) stay borderless. Page-level dividers stay where they are, only stronger: moving all lines inside cards is part of G0 / G5)
- [x] A3 (no switch. `NumInput` takes `label` (aria-label), `id` and `describedby`; `NumRow` makes its title a real `<label for>` (a click on it focuses the field) and its hint the field's description, so Sensitivity, DAC output, DAC volume and System volume warning have names. Set by ear boost fields are "Treble boost, dB". Checked every field, select, check box and slider of Library settings, Main settings (also with I don't know and Flat at Custom), Preview, EQ, Set by ear (markers, step, result) and Find my volume with Playwright `ariaSnapshot()`: all named. Repeated names were also made unique where cheap: group settings and group filters carry the group name ("Bass curve", "Bass filter 1 Q", "Bass filter 1 type: Peaking"), the Set by ear Step boxes "Step at Low", the EQ card switch "EQ on". Left as is: "Group name" and "Marker name" repeat, their value tells them apart)
- [x] A6 (Decided: B won (remove is the last item of the type menu; `RemoveBand.svelte` deleted). A/B: where remove goes. A = trash button at the foot of each band / group filter column, recommended; B = last item of the type menu; C = 24 px x in the type box, type menu moved left. With A and B the type box holds only the type menu, so its click-to-toggle space got bigger, not smaller. Every clickable target in scope measured with Playwright `getBoundingClientRect` (checkboxes by their wrapping label), all pages and states at 1280x860 and 800x700, each option: none under 24x24 now. Fixed besides remove: EQ gain -/+ 20 -> 24 px wide (the stepper runs 4 px into the gap each side so -12.5 still fits), EQ gain slider 20 -> 24 wide, group on dot 14 -> 24 px target (dot still 14), marker names under the level slider 17 -> 24 px tall (rows 24 apart), "Find my volume" link and the "Use currently set playing volume" / Set by ear "Step" labels min 24 tall, the I don't know check box gets a 24 px label round it, settings tab close buttons 20 -> 24 (`web/player/TabStrip.svelte`, only shown with settings open). Undo / redo were already 26. Left as is: the player bar sliders, out of scope)
- [x] G4 (Decided: B won (T3 exact, breadcrumb 14/500, hints 12, now the base tokens). G4R: B won, the 14/500 readout. A/B, two switches. T3 measured with getComputedStyle (settings-general, -appearance, -voice): breadcrumb 14/500 ("Settings" muted), section 16/600 lh 24, row title 14/500 lh 20, description 12/400 lh 18 muted, control text 14/400, small buttons 12/500. Built: page title "Settings / Library", "Settings / Main", "Settings / Equalizer", "Settings / Find my volume" (shared `.page-title`, "Settings /" muted 400); `.sec-title` 16/600; `.lab` row title 14/500; hints (`.lab small`, `.sec-sub`, EQ card filters line) muted, lh 18; `<b>` 600 in the settings; profile labels 14/500; Preview level, level slider value 16/600 and its -/+ 16. Inter Medium (500, v4.0, same version as the other Inter files) added, before it a 500 fell back to Regular. G4: A = page title 16/600, hints 13 (the finding, recommended); B = T3 exact, breadcrumb 14/500, hints 12. G4R, the header level readout (was 18/700): A = 16/600 like the page title (recommended), B = 14/500. Census with Playwright on every page: sizes left 12, 13, 14, 16; no 11, 15, 18 (graph axis text 12). The confirm dialog (used only by the settings) gets the new title, its message stays 14. Player: unchanged, it uses none of these classes. Left for later: 14/600 for marker / group names and table heads, a semibold kept for values)
- [x] G5 (Decided: A won (Equalizer pages 1100, the rest 848). with G0 option B, which cannot be separated from it. T3 measured with getComputedStyle (settings-general, -maintenance): column 896 max with 24 px sides = 848 cards, 24 on top, 48 below, sections 32 apart, section title 16/600 min 28 tall inset 16 (on the row titles), 10 above its card, card radius 12, 1 px edge, no padding, rows 12/16 padding with a 1 px line between, 66 tall with a description, controls 16 from the card's right edge. Built shared classes in theme.css for G0 option A to reuse: `.set-col` (column, `.wide` = 1100), `.set-hd` (page header on the same column, page title on the card edge), `.set-sec`, `.set-sec-hd` (title row, `.end` for actions on the right), `.set-card` (`.pad` = 16 for free content), `.set-row` (min 56, 12/16), `.set-rows` (a group of rows, e.g. dimmed), `.set-block` (a padded part of a card), `.set-cards` (a list of cards, 16 apart). Title to card 8 (T3 10, kept on the grid), 24 between cards in a section. Applied to Library settings, Main settings (Gear is now one card like Volume markers; Preamp, Live math, Updates, Export each a card), Preview (graph card, profile card, group cards radius 12 / padding 16 / 16 apart, Set by ear results as cards, EQ card), EQ tab (one card: toolbar, graph, band editor as parts divided by lines), Set by ear (each step a card, text inset 16) and Find my volume. The EQ tab now scrolls in the shared floating Scroll, so it no longer jumps 15 px against Preview; any native scrollbar left in the settings (band and filter lists) is thin. G5 (A/B): A = Equalizer tabs in a 1100 column, the rest 848, recommended (graphs and band editor stay big, one width over the three tabs so the header does not move); B = 848 everywhere. Not done: the left nav (G0 option A, next); row content and wording unchanged (Gear profile still puts its controls next to the label, see G3); spacing inside the EQ band editor and group cards kept where it aligns label columns (10 / 6))
- [x] G0 (Decided: A won (one Settings window with the left nav; `TabStrip.svelte`, `nav.open`, `closeTab` and the Equalizer's Seg tabs deleted). A/B: A = one Settings window with a left nav, recommended; B = separate tabs, the G5 page body (fd6fe6f), unchanged. T3 measured with getComputedStyle (settings-general): nav 240 wide, 8 padding, items 32 tall 4 apart, padding 6/10, radius 8, icon 16, 8 to the label, 14/500 muted until active, active item raised; group labels 12/500 muted, 16 above, 4 below; Maintenance / Labs / About at the foot. Built `web/eq/SettingsNav.svelte`: Back to library; Library, Gear & volume; "Equalizer": Volume boost, EQ bands, Set by ear; at the foot Advanced, About. It only switches `nav.settings`, `nav.eq.tab` and the new `nav.main.page`; the existing pages are mounted unchanged in the frame (EqSettings shows Gear + markers + preamp, Live math + export / reset, or Updates for the three Main parts). Breadcrumb `web/eq/PageTitle.svelte` ("Settings / Equalizer / EQ bands"), used by both options. Find my volume: "Settings / Gear & volume / Find my volume", a back arrow and a link on "Gear & volume"; Escape (S4) still stops a measurement first, then goes up to Gear & volume. Player bar: Library settings / Equalizer / Main settings open the matching entry (Equalizer at its last sub-entry, Main settings at Gear & volume) and close the window when it already shows that entry. Header level readout, % / dB, power button and system volume warning stay on Gear & volume and the Equalizer entries, not on Library, Advanced, About. Tab strip: none in A. With one Settings window the strip would hold only "Library | Settings", a second "where am I" next to the nav, and cost 34 px of height that 700 px windows need; "Back to library" at the top of the nav, Escape and the player bar buttons leave it. At under 1000 px wide the nav becomes a 52 px icon rail (as the player's collapsed sidebar), names fly out on hover; at 800 the cards keep about 680 px. Page texts unchanged (E3 / M2 wording only in the nav). M2 option A and F3 are largely covered by this, left unticked for their own pass: M2-A still wants "Restore defaults" in the header; F3 the "<- Gear & volume" wording)
- [x] G2(A/B) (Decided: A won (T3's switch; the check box branch of `Switch.svelte` deleted). one shared `web/player/ui/Switch.svelte`, always at the right end of its row with the text on the left: the Equalizer power button (now "Equalizer" + switch in the header), the EQ card "On", Gear "I don't know my sensitivity", Preview "Use currently set playing volume", the group on / off (the dot is gone, the switch sits in the group header), the band / filter on / off (a new "On" row at the top of each column; the type box is only the type menu now) and Updates "Update automatically". A = T3's switch as measured (30 x 18 track, 2 px padding, 14 px round thumb, --primary when on, off track --range-track 3:1 with a --text2 thumb, 24 px tall target, A5 ring round the track), recommended; B = the app's check box in the same place (Enter toggles it too). Set by ear "Step" stays a check box (it picks markers). The click on a group's empty background is left for G3. Updates row checked only with a mocked `supported` status: the dev copy hides it)
- [x] G3 (no switch. Groups.svelte: the click on a group card's background, its "Click an empty part..." tooltip, the pointer cursor and the hover border are gone; only the header switch turns a group off or on. In a switched-off group the filter switches keep their own state at 60% (A4) with their normal thumb colours, so an "on" filter no longer reads as playing. Scan of the settings pages (web/eq, Library settings, App): no other click on empty space toggles anything; the EQ graph's click on an empty spot adds a filter (its editing gesture, not an on / off, left as is). The unused `power` icon (icons.ts and web/assets/icons/power.svg) is removed, nothing used it, player included)
- [x] G1(A/B) (Decided: B won (the confirm dialog; the undo toast (`toast.svelte.ts`, the undo part of `remove.ts`, Markers' undo) deleted). A = undo toast, recommended; B = confirm dialog. One path, `web/eq/remove.ts`, for the volume group, volume marker, group filter, EQ band (band column, group filter column and the graph's Delete key / right-click / editor trash) and Set by ear "Start over". A: toast "Group \"Bass\" removed. Undo", 6 s, the timer waits while the pointer or focus is on it; Undo puts the item back at its old index. The toast's undo is its own, not the EQ tab's history: it holds the list the item came from and only puts it back while that list is still in use (not after a profile or gear profile switch, nor after the EQ tab's undo / redo, which replaces the lists; the toast then goes) and has room; on the EQ tab the restore is simply recorded as the next history step. Marker undo also gives back Flat at and the groups' Full at that pointed at it. One toast at a time, a newer remove replaces it. All toasts now come from one `web/player/ui/Toasts.svelte` (error, update, undo; stacked, same look; the update's Restart now is a 28 px button now, was 22). Places that asked keep asking. From G3: Groups.svelte's switch reset uses `--text-base` / `--text2-base`, new in theme.css. Left as is: removing a group of the built-in profile forks it as before; Undo brings the content back but the forked profile stays)
- [ ] E1
- [ ] E2
- [ ] E3(A/B)
- [ ] G6
- [ ] G7
- [ ] G11
- [ ] T1
- [ ] T2
- [ ] T3
- [ ] T4
- [ ] T5
- [ ] T6
- [ ] L1
- [ ] L2(A/B)
- [ ] L3
- [ ] L4
- [ ] L5
- [ ] L6
- [ ] L7
- [ ] E4
- [ ] E5
- [ ] E6
- [ ] E7
- [ ] E8(A/B)
- [ ] E9
- [ ] E10(A/B)
- [ ] E11
- [ ] E12
- [ ] E13
- [ ] S5
- [ ] S6
- [ ] S7
- [ ] S8
- [ ] S9
- [ ] S10(A/B)
- [ ] S11
- [ ] M1
- [ ] M2(A/B)
- [ ] M3
- [ ] M4
- [ ] M5
- [ ] M6
- [ ] M7
- [ ] M8
- [ ] M9
- [ ] M10
- [ ] M11(A/B)
- [ ] F1
- [ ] F2
- [ ] F3
- [ ] F4
- [ ] U1
- [ ] U2
- [ ] U3
- [ ] U4
- [ ] G9
- [ ] G10
- [ ] A7
- [ ] A8

## Notes for the next run
- Run app: `SEV_DATA_DIR=<scratch>/data bun server/main.ts --dev --no-window` (port 4477), add a folder of generated wavs.
