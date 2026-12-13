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
  { id: "C", label: "C: In the type box", note: "24 px x at the right end of the type box, type menu moved to the left" },
]);

defineVariant("G4", "Page title and hint size", [
  { id: "A", label: "A: 16 / 13", note: "Page title 16/600 (\"Settings / Equalizer\", as strong as a section title), hints 13 px (recommended)" },
  { id: "B", label: "B: T3 exact", note: "Breadcrumb 14/500 as in T3's settings header, hints 12 px as T3's descriptions" },
]);

defineVariant("G4R", "Level readout in the header", [
  { id: "A", label: "A: 16/600", note: "As strong as the page title, no longer louder (recommended)" },
  { id: "B", label: "B: 14/500", note: "Quiet, like a row title; the number stops being the loudest thing on the page" },
]);

defineVariant("G5", "Column width of the Equalizer tabs", [
  { id: "A", label: "A: Wide", note: "Preview, EQ and Set by ear in a 1100 px column so the graphs and band editor stay big; Library, Main and Find my volume 848 like T3 (recommended)" },
  { id: "B", label: "B: 848 all", note: "Every settings page in T3's 848 px column, graphs included: one width everywhere, smaller graphs" },
]);

defineVariant("G0", "Settings frame", [
  { id: "A", label: "A: One window", note: "One Settings window with a left nav (Library, Gear & volume, Equalizer: Volume boost, EQ bands, Set by ear; Advanced, About), breadcrumb, no tab strip; Find my volume is a sub-page of Gear & volume (recommended)" },
  { id: "B", label: "B: Separate tabs", note: "Library settings, Equalizer, Main settings and Find my volume each in their own tab next to Library, with T3's page body" },
]);

defineVariant("G2", "On / off controls", [
  { id: "A", label: "A: Switch", note: "T3's switch (30 x 18, round thumb, blue when on) at the right end of the row for every on / off setting; check boxes only pick items in a list (Set by ear steps) (recommended)" },
  { id: "B", label: "B: Check box", note: "The app's check box, in the same place every time: label on the left, box at the right end of the row" },
]);

defineVariant("G1", "Removing a group, marker, filter, band", [
  { id: "A", label: "A: Undo toast", note: "Removed at once; a toast \"Band 3 removed. Undo\" stays 6 s (longer while the pointer or focus is on it) and Undo puts it back where it was. Volume group, marker, group filter, EQ band, Set by ear Start over (recommended)" },
  { id: "B", label: "B: Confirm", note: "The app's confirm dialog asks before each of those removes" },
]);
