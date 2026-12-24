# Settings fidelity: web against desktop

Rule: [docs/next/NATIVE.md](../docs/next/NATIVE.md), "Settings fidelity". Where a setting lives may follow Hummingbird; graphs
and interactions must match the web version. Screenshots in [screenshots/](screenshots/), `web-*` beside `desktop-*`.

How they were made: the desktop app under Xvfb with software Vulkan and Hummingbird's dummy audio device; the web version's
PWA build in headless Chromium, muted. Nothing was heard, and nothing ran on real audio hardware, a real GPU or a light theme.

Marks: `[x]` ported and seen working, `[~]` ported with the difference named, `[ ]` not ported.

## Equalizer (`web/eq/Peq.svelte`, `FreqGraph.svelte`, `Knob`/`NumInput`/`FilterType`)

- [x] Frequency graph: log axis, dB axis with automatic steps, grid, Bass / Mids / Treble, curves (with boost / EQ, the gear,
      "With the equalizer on" dashed, target dashed), the added area filled, legend
- [x] Hover: dashed line, a dot on every curve, card with frequency and values, flips side past the middle
- [x] Equalizer switch; the bands dim while it is off and stay editable
- [x] Band switch, type menu with curve drawings, check mark and "Remove band N" (asks first)
- [x] Gain fader: drag, click, arrows, Page Up / Down, 0.1 dB steps
- [x] − / + around the gain; gain, frequency, Q and preamp typed (taken while typing when in range, clamped on Enter or
      leaving, arrow keys step, comma as decimal point)
- [x] Add band column; Reset (asks first)
- [x] Undo / redo: 50 steps, one per drag (400 ms pause), per profile, kept across sub pages, goes on when the built-in
      profile forks
- [x] "x dB more to avoid clipping" beside the preamp
- [~] Undo / redo are text buttons with arrows: upstream has no undo icons
- [~] "Listening on": Add, Duplicate, Rename and Remove are buttons under the picker, not items in its menu
- [~] Import and export need the system's file dialog (a portal on Linux): not tried here, there is none
- [~] Colours are the web version's and the window's text colour: upstream's theme is private to its `ui` module
- [~] No focus rings on the fader and switches; switches and menu are not reachable with Tab

## Sound: the preview (`Preview`, `BoostChart`, `ResponseGraph`, `LevelScale`, `NumberRow`)

Screenshots `*-preview*.png`.

- [x] By volume / Frequencies; the numbers row (level, each group's dot, name, boost; "Volume boost is off")
- [x] By volume: dB and percent axes, marker lines, curves per group, the level now with its dots, hover crosshair and card,
      grey while the boost is off, flat while the original is held
- [x] The level axis grows with the level and eases there; "Reduced motion" jumps
- [x] Set by ear dots as rings, with the fit dashed, and the two pickers
- [x] Frequencies: each group's share filled in its color, Without and Target, an axis that stays put, hover
- [x] Level slider under the plot: drag, marker ticks and names (two rows), click a name or tick, arrows, wheel once clicked
- [x] Follow what plays (the slider then moves the player volume); greyed when the volume is above the slider's top
- [~] The view, the dots picked and the fit are kept while the app runs, not across restarts
- [~] Follow, the wheel and Set by ear rings: not seen working here (no saved result at the time, xdotool wheel not tried)
- [~] No focus ring on the slider's thumb

## Volume boost groups (`Groups`, `GroupSlider`, `fullAt.ts`)

Screenshots `*-groups*.png`.

- [x] One card per group, two beside each other: colour dot, name, Edit / Done, switch, bin when open (asks; not the last)
- [x] Boost slider without a thumb, scaling the other filters; dimmed while off
- [x] Full below: one slider in %, takes a marker a drag comes within 2 % of or a key steps onto, the marker's name under it
- [x] Curve, its values as slider and typed number (ratio scale for wide ranges), filter rows (type menu, frequency, Q,
      gain, switch, remove with a question), Add filter, Add group
- [x] "By volume" switch over the cards
- [x] A name reads as plain text, with its box under the pointer and while edited; taken at every letter
- [~] Arrows and Page Up / Down on these sliders, and the Set by ear table note: not tried here

## Loudness (`Loudness`, `Markers`, `LevelSlider`, `LoudWhy`, `Gear`), under "Headphones"

Screenshots `*-markers.png`, `*-measure.png`, `desktop-loudness.png`.

- [x] Markers quietest first with their colours; % or dB typed; the quietest and the flat one fixed in %, with why on
      hover; Measure, bin (asks), Add, Defaults (asks), "Graphs start below the quietest marker by"
- [x] Measure: the volume starts quiet and never louder, the large level slider, what to do, the "raise / lower it"
      warnings, "This is ...", Cancel, the volume back afterwards, no volume limit meanwhile
- [x] Why this loud: the steps as lanes with the no-boost line, "You hear"
- [x] Headphones: type, gear and target curve, Specs / dB / Don't know, typed numbers; volume limit, preamp
- [~] Measure has no built-in test song: play a song
- [~] No Escape to cancel; curve files cannot be imported (nothing on the desktop keeps them); no reminder fields
- [~] "No boost from" (a marker or a level) is desktop only

## Set by ear (`SetByEar`, `BoostChart` in its ear mode, `EarCard`)

Screenshots `*-ear-*.png`.

- [x] Markers / Map steps; the large volume slider with the markers in their colours, which jump there; "Set to x %"
- [x] One slider per group with its 0 dB line and typed value; Plot values / Plotted; Hold: no boost; Turn up to / Turn
      back down; next dot suggested
- [x] Volume change graph with filled dots: drag up and down (the axis holds still), value and cross at the pointer,
      faint curves before the first dot; frequency response instead
- [x] Dot table with Turn up / down / Here and remove; Use this sound with what is missing
- [x] Result card: name, date, In use / Use this sound, Undo, Edit, the graph with marker names, the table, the Curve
      values and type; pick, rename, duplicate, delete
- [x] Suggested dots are dashed rings; "Filters" folds out each group's switch and filters
- [~] No "Loop 10 s" (the player cannot loop a part), no keys on the dots, no Compare songs strip
- [x] Plot | Compare: Set by comparing (`EarCompare`): quiet and loud volumes, A/B/Can't tell/Back, hover or press a tile to
      hear it, Detailed and Simple graphs, fine sliders, Use this sound; screenshots `*-compare*.png`
- [~] The loop is made by seeking back every 4 s; its timing could not be checked here (the silent test device runs
      much faster than real time)

## Magic finder, Spatial audio, Export and reset (`MagicFinder`, `Spatial`, `Brir`, `ExportReset`)

Screenshots `*-magic*.png`, `*-spatial.png`, `*-export.png`.

- [x] Magic finder: the three numbered steps, dB/Vrms, dB/mW with impedance, max dB, the reference volume and "Use the
      volume now", Find my values, the result with before and after curves and Undo; a rising boost eases in
- [x] Head models as cards with what choosing downloads and the progress; your own SOFA heads; virtual speakers; room file
- [x] Import, Export, Reset to defaults (asks)
- [~] Step 2 asks to keep the computer's volume at 100 % (the desktop does not read it); no web result was made to compare
- [~] No on / off switch for the room file (remove it instead)
- [ ] Loudness lab page (the lab is not wired into desktop playback)

## Sidebar picture (`SidebarVisual`, `BoostGraph`)

Screenshots `*-sidebar.png`.

- [x] The boost over the frequencies at the bottom of the sidebar, in the groups' colours, with each group's amount; the
      scale grows at once and goes back after a while; flat with the reason when the boost is off, muted or silent; a click
      opens the Dreepy page
- [~] Hidden while Dreepy is off or the sidebar is collapsed; no other visualisers to choose
