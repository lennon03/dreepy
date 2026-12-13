// Every A/B switch in one place. Add one defineVariant per finding with options; delete it once the human has chosen.
// Example: defineVariant("E10", "Band list layout", [{ id: "A", label: "A: Table", note: "Recommended" }, { id: "B", label: "B: Cards" }]);
import { defineVariant } from "./variants.svelte";


defineVariant("A1", "Space on a focused button", [
  { id: "A", label: "A: After Tab", note: "Space presses a control reached with Tab; after a mouse click it still plays / pauses (recommended)" },
  { id: "B", label: "B: Always", note: "Space always presses the focused control, as in a browser" },
]);
