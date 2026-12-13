# A/B switches (dev variant picker)

Some findings in `ui_findingsV2.txt` have more than one fix. Every option is built and kept behind a switch,
so the options can be compared live in the app. Once the human has chosen, the losers are deleted.

## Open the picker

Press **Ctrl+Shift+V** anywhere in the app (dev server or built app), or open Settings > About > Design switches > **Open**. A small panel opens at the bottom left.
Each row is one finding: its id, title, and a segmented control with its options. The note of the chosen
option is shown under it. Picks apply at once and are kept in localStorage (`sev-variants`).

- **Copy** copies the current choices as text, e.g. `E10=B, G2=A`, to paste back as the decisions.
- **Reset all to recommended** puts every switch back on its recommended option.
- Esc or Ctrl+Shift+V closes it. Keys pressed inside the panel (Space included) do not reach the app.

## Add a switch

1. Register it in `web/dev/registry.ts` (all switches live there, in one place). The first option is the
   recommended one, unless a 4th argument names another.

   ```ts
   defineVariant("E10", "Band list layout", [
     { id: "A", label: "A: Table", note: "Rows with inline fields (recommended)" },
     { id: "B", label: "B: Cards", note: "One card per band" },
   ]);
   ```

2. Branch on it where the code differs. `variant()` is reactive: read it in markup, `$derived` or `$effect`,
   not at module top level.

   ```svelte
   <script lang="ts">
     import { variant } from "../dev/variants.svelte";
   </script>
   {#if variant("E10") === "B"}<BandCards />{:else}<BandTable />{/if}
   ```

3. Add a row to the table below.

## Remove the losers once chosen

For each finding:

1. `grep -rn 'variant("E10")' web` and keep only the chosen branch at each hit (drop the `variant` import if unused).
2. Delete any components or styles only the losing options used (see "Where in the code").
3. Delete its `defineVariant("E10", ...)` line in `web/dev/registry.ts` and its row below.

When the table is empty, the whole picker can go: delete `web/dev/` and the `<VariantPanel />` line and import
in `web/App.svelte`.

## Switches

| Id | Options | Recommended | Where in the code |
|---|---|---|---|
| A1 | A: Space presses a control reached with Tab, a mouse-clicked one still lets Space play / pause. B: Space always presses the focused control | A | `web/App.svelte`: `pressing()` (the `variant("A1")` check), `down` / `clicked` and the `onpointerdowncapture` / `onfocusin` window handlers (only A needs them) |
| G8 | A: field, select, check box and toggle-group edges 3:1 (`#64646c`), slider tracks 3:1, card edges and lines `#3a3a40` (1.7:1). B: softer, edges and tracks `#46464e` (2:1), lines `#303035` | A | `web/theme.css`: the G8 tokens in `:root` (`--control-border`, `--control-border-hover`, `--range-track`, `--line`) and the `:root[data-g8="B"]` line; `web/App.svelte`: the `$effect` that sets `data-g8` |
| A6 | Where a band's remove button goes. A: a trash button at the foot of each EQ band and group filter column. B: last item of the type menu, after a line. C: a 24 px x at the right end of the type box, type menu moved left | A | `web/eq/FilterType.svelte` (the `variant("A6")` checks: B's menu item, C's `.x` button and `.end` class); `web/eq/RemoveBand.svelte` (only A, delete if A loses) and its `{#if variant("A6")}` lines plus the `.lr` label spacer in `web/eq/Peq.svelte` and `web/eq/Groups.svelte` |
| G4 | Page title and hint size. A: page title 16/600 ("Settings / Equalizer"), hints 13 px. B: T3 exact, breadcrumb 14/500, hints 12 px | A | `web/theme.css`: `--fs-page`, `--fw-page`, `--fs-hint` in `:root` and the `:root[data-g4="B"]` line; `web/App.svelte`: the G4 `$effect` that sets `data-g4` / `data-g4r` |
| G4R | Header level readout. A: 16/600, as strong as the page title. B: 14/500, like a row title | A | `web/theme.css`: `--fs-readout`, `--fw-readout` and the `:root[data-g4r="B"]` line; `web/App.svelte`: the same G4 `$effect` |
| G5 | Column width of the Equalizer tabs. A: Preview, EQ and Set by ear in a 1100 px column (graphs and band editor stay big), the other settings pages 848. B: every settings page 848, as T3 | A | `web/theme.css`: the `:root[data-g5="B"]` line after `.set-col, .set-hd` (and the `.wide` rule if B wins: then drop `class:wide` in `web/eq/EqSettings.svelte` and `wide` in `web/eq/Peq.svelte`); `web/App.svelte`: the G5 `$effect` that sets `data-g5` |
| G0 | A: one Settings window with a left nav (T3: 240 px, items 32 tall, 4 apart, icon 16, 14/500, group label "Equalizer" 12/500), breadcrumb "Settings / <entry>", "Back to library" at the top of the nav and no tab strip; entries Library, Gear & volume, Equalizer (Volume boost, EQ bands, Set by ear), Advanced, About; Find my volume is a sub-page of Gear & volume (back button, crumb link, Escape goes up); under 1000 px wide the nav is a 52 px icon rail. B: separate tabs (Library settings, Equalizer, Main settings, Find my volume) with the G5 page body | A | `web/eq/SettingsNav.svelte` (only A, delete if B wins) and the `variant("G0")` hits: `web/App.svelte` (frame and tab strip), `web/player/nav.svelte.ts` (`toggleTab`, `escape`; `nav.main` and `MainPage` are A only), `web/eq/EqSettings.svelte` (`one`, `part`, `has()`), `web/eq/PageTitle.svelte` (keep it either way, with B it is just "Settings / <b>"); the six icons headphones, ear, chart-line, adjustments-horizontal, tool, info-circle in `web/assets/icons` and `icons.ts` (A only). If A wins: `TabStrip.svelte`, `nav.open`, `closeTab` and the Equalizer's Seg tabs in EqSettings can go |
| G2 | On / off controls. A: T3's switch (30 x 18 track, 14 px round thumb, --primary when on) at the right end of the row. B: the app's check box in the same place | A | `web/player/ui/Switch.svelte` (its one `variant("G2")` branch); every place uses `<Switch>`: `EqSettings.svelte` (header), `FixedCard.svelte`, `Gear.svelte`, `Preview.svelte`, `Groups.svelte` (group header and band "On" row), `Peq.svelte` (band "On" row), `Updates.svelte` |
| G1 | Removes that did not ask (volume group, marker, group filter, EQ band incl. the graph's Delete / right-click, Set by ear "Start over"). A: removed at once, toast "Band 3 removed. Undo" for 6 s (held while hovered or focused), Undo puts it back at its place (a marker also gets Flat at / Full at back). B: the app's confirm dialog first | A | `web/eq/remove.ts` (the one `variant("G1")` check; every caller goes through `remove()` / `removeFilter()`, keep them either way). If B wins: drop the undo part (`spliceOut`, the `run` return values, the Markers undo block) and `undoToast` / the `.live` block in `web/player/ui/Toasts.svelte` and `toast.svelte.ts`. If A wins: drop the `nav.confirm` line and the `title` / `message` / `label` texts |
