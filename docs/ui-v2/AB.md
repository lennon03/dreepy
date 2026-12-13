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

## Decided

The losers are deleted; the winners are the app's only behaviour now.

- **A1 = A**: Space presses a focused control only when Tab moved focus there; after a mouse click Space still plays / pauses.
- **G8 = B**: softer edges, fields and slider tracks `#46464e` (about 2:1), card edges and lines `#303035`.
- **A6 = B**: a band's or group filter's remove is the last item of its type menu, after a line.
- **G4 = B**: T3's type scale, breadcrumb 14/500 and hints 12 px.
- **G4R = B**: the header level readout is 14/500, quiet like a row title.
- **G5 = A**: the Equalizer pages (Volume boost, EQ bands, Set by ear) in a 1100 px column, the other settings pages 848.
- **G0 = A**: one Settings window with a left nav and a breadcrumb, no tab strip; Find my volume is a sub-page of Gear & volume.
- **G2 = A**: on / off settings use T3's switch at the right end of the row.
- **G1 = B**: removing a volume group, marker, group filter, EQ band or Set by ear draft asks first in the confirm dialog.
