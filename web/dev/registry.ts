// Every A/B switch in one place. Add one defineVariant per finding with options; delete it once the human has chosen.
// Example: defineVariant("E10", "Band list layout", [{ id: "A", label: "A: Table", note: "Recommended" }, { id: "B", label: "B: Cards" }]);
import { defineVariant } from "./variants.svelte";


defineVariant("A1", "Space on a focused button", [
  { id: "A", label: "A: After Tab", note: "Space presses a control reached with Tab; after a mouse click it still plays / pauses (recommended)" },
  { id: "B", label: "B: Always", note: "Space always presses the focused control, as in a browser" },
]);

defineVariant("G8", "Edges of fields, tracks, cards, lines", [
  { id: "A", label: "A: 3:1", note: "Field, select, check box and toggle-group edges 3:1 against the page and cards, slider tracks 3:1, card edges and lines 1.7:1 (recommended)" },
  { id: "B", label: "B: Softer", note: "Edges and tracks 2:1, card edges and lines 1.5:1, nearer T3's quiet dark look" },
]);

defineVariant("A6", "Where a band's remove button goes", [
  { id: "A", label: "A: Under the column", note: "A trash button, full column width, at the foot of each band and group filter, away from the type menu (recommended)" },
  { id: "B", label: "B: In the type menu", note: "Last item of the type menu, after a line; no remove button in sight" },
  { id: "C", label: "C: In the type box", note: "24 px x at the right end of the type box, type menu moved to the left, the on / off space between them" },
]);
