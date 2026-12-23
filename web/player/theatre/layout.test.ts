// Hummingbird has no test for its layout: the figures here are worked out from the code of src/ui/theater.rs.
import { expect, test } from "bun:test";
import { columnMode, computeLayout, singleView } from "./layout";

// the layout takes the window less 6 px on each side
const at = (w: number, h: number, queue: boolean, lyrics: boolean) => computeLayout(w - 12, h - 12, queue, lyrics);

test("columns by shape and width", () => {
  expect(columnMode(759, 500)).toBe("single");
  expect(columnMode(800, 1100)).toBe("single"); // under 3:4
  expect(columnMode(760, 500)).toBe("double");
  expect(columnMode(1099, 600)).toBe("double");
  expect(columnMode(1500, 1000)).toBe("double"); // 3:2 still
  expect(columnMode(1501, 1000)).toBe("triple");
});

test("lyrics win in one column", () => {
  expect(singleView(true, true)).toBe("lyrics");
  expect(singleView(true, false)).toBe("queue");
  expect(singleView(false, false)).toBeNull();
});

test("1280x800: three columns with both panels, two with one, the art alone with none", () => {
  const both = at(1280, 800, true, true);
  expect(both.padding).toBe(28);
  expect(both.body.kind).toBe("columns");
  if (both.body.kind !== "columns" || both.body.panels.kind !== "side") throw new Error("side by side");
  expect(both.body.playbackWidth).toBeCloseTo(1212 * 0.32);
  expect(both.body.panels.queueWidth).toBeCloseTo(1212 * 0.26);
  expect(both.body.playback).toEqual({ kind: "large", art: 1212 * 0.32 });

  const one = at(1280, 800, false, true);
  if (one.body.kind !== "columns" || one.body.panels.kind !== "stacked") throw new Error("stacked");
  expect(one.body.panels.width).toBeCloseTo(1268 * 0.42);
  // the height is what limits the art here: 716 - 222 - 28
  expect(one.body.playback).toEqual({ kind: "large", art: 466 });

  expect(at(1280, 800, false, false).body).toEqual({ kind: "playback", playback: { kind: "large", art: 466 } });
});

test("1920x1080: the art and the queue column stop at their largest", () => {
  const r = at(1920, 1080, true, true);
  if (r.body.kind !== "columns" || r.body.panels.kind !== "side") throw new Error("side by side");
  expect(r.body.playbackWidth).toBe(560);
  expect(r.body.panels.queueWidth).toBe(480);
  expect(r.body.playback).toEqual({ kind: "large", art: 560 });
});

test("1000x700: the panels stacked in one column", () => {
  const r = at(1000, 700, true, true);
  expect(r.mode).toBe("double");
  if (r.body.kind !== "columns" || r.body.panels.kind !== "stacked") throw new Error("stacked");
  expect(r.body.panels.width).toBeCloseTo(988 * 0.42);
});

test("390x844: one column, a panel or the art", () => {
  expect(at(390, 844, false, true)).toEqual({ mode: "single", padding: 20, body: { kind: "panel", panel: "lyrics" } });
  expect(at(390, 844, false, false).body).toEqual({ kind: "playback", playback: { kind: "large", art: 338 } });
});

test("844x390: a short window gets the thumbnail row, with the volume", () => {
  const r = at(844, 390, false, true);
  expect(r.padding).toBe(20);
  if (r.body.kind !== "columns") throw new Error("columns");
  expect(r.body.playback).toEqual({ kind: "compact", volume: true });
});

test("320x240: no panel and no volume", () => {
  expect(at(320, 240, true, true).body).toEqual({ kind: "playback", playback: { kind: "compact", volume: false } });
});
