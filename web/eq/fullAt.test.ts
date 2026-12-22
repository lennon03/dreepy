import { expect, test } from "bun:test";
import { DEFAULT_SETTINGS } from "../../shared/defaults";
import { fullAtDbOf, levelPercent } from "../../shared/math";
import type { Settings, VolumeGroup } from "../../shared/types";
import { fullLevelOf, fullMarkOf, setFullLevel, setFullMark, snapMark } from "./fullAt";

const s: Settings = structuredClone(DEFAULT_SETTINGS);
s.markers = [{ id: "lo", name: "Lo", db: 50 }, { id: "mid", name: "Mid", db: 68 }, { id: "hi", name: "Hi", db: 80 }];
delete s.gear.flatAtMarker;
s.gear.flatAtDb = 80;
const group = (more: Partial<VolumeGroup>): VolumeGroup => ({ ...structuredClone(s.groups[0]!), fullAtDb: 18, ...more });

test("every kind of saved Full at reads as the same level and is left as stored", () => {
  const cases: [Partial<VolumeGroup>, number, string | undefined][] = [
    [{ fullAtMarker: "mid" }, 68, "mid"],
    [{ fullAtMarker: "hi" }, 62, undefined], // no longer below flat: the distance
    [{ fullAtMarker: "gone" }, 62, undefined],
    [{ fullAtLevelDb: 41.25 }, 41.25, undefined],
    [{ fullAtLevelDb: 90 }, 62, undefined],
    [{ fullAtDb: 30 }, 50, undefined],
  ];
  for (const [more, level, mark] of cases) {
    const g = group(more), before = JSON.stringify(g);
    expect(fullLevelOf(g, s)).toBeCloseTo(level, 9);
    expect(fullMarkOf(g, s)?.id).toBe(mark);
    expect(JSON.stringify(g)).toBe(before);
  }
});

test("picking a value writes the same one back", () => {
  for (const level of [41.25, 62, 66.5, 51.07]) {
    const g = group({ fullAtMarker: "mid" });
    setFullLevel(g, level);
    expect([g.fullAtLevelDb, g.fullAtMarker]).toEqual([level, undefined]);
    expect(fullLevelOf(g, s)).toBeCloseTo(level, 9);
  }
  const g = group({ fullAtLevelDb: 55 });
  setFullMark(g, "mid", s);
  expect([g.fullAtMarker, g.fullAtLevelDb, g.fullAtDb]).toEqual(["mid", undefined, 12]);
  expect(fullAtDbOf(g, s)).toBe(12);
  // tied to the marker: it follows it
  expect(fullLevelOf(g, { ...s, markers: s.markers.map((m) => (m.id === "mid" ? { ...m, db: 70 } : m)) })).toBe(70);
});

test("every whole percent of the slider shows again as itself", () => {
  const range = { minDb: 68, maxDb: 80 };
  for (let p = -50; p < 100; p++) {
    const g = group({});
    setFullLevel(g, range.minDb + (p / 100) * (range.maxDb - range.minDb));
    expect(Math.round(levelPercent(fullLevelOf(g, s), range)) + 0).toBe(p);
  }
});

test("a drag snaps lightly; a key steps onto a marker and off it again", () => {
  const marks = [{ id: "a", at: 0 }, { id: "b", at: 33.3 }, { id: "c", at: 60 }];
  expect(snapMark(50, 58.5, marks, false)).toBe("c");
  expect(snapMark(50, 57, marks, false)).toBeUndefined();
  expect(snapMark(32, 33, marks, true)).toBeUndefined();
  expect(snapMark(33, 34, marks, true)).toBe("b");
  expect(snapMark(33.3, 34, marks, true)).toBeUndefined();
  expect(snapMark(34, 33, marks, true)).toBe("b");
  expect(snapMark(60, 61, marks, true)).toBeUndefined();
  expect(snapMark(60, 59, marks, true)).toBeUndefined();
  expect(snapMark(61, 60, marks, true)).toBe("c");
  expect(snapMark(70, 20, marks, true)).toBe("c"); // a page key stops at the first
});
