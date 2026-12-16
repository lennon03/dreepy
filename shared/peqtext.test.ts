import { expect, test } from "bun:test";
import { formatPeq, parsePeq } from "./peqtext";

test("export then import gives the same bands", () => {
  const bands = [{ freq: 450, q: 0.7, gainDb: 2 }, { freq: 7000, q: 1.5, gainDb: -3, enabled: false }];
  expect(parsePeq(formatPeq(bands, -2))).toEqual({ filters: bands, preampDb: -2, skipped: 0 });
});

test("shelves are read, other filter types are skipped and counted", () => {
  const r = parsePeq("Filter 1: ON LSC Fc 105 Hz Gain 5 dB Q 0.7\nFilter 2: ON PK Fc 30000 Hz Gain 40 dB Q 1\nFilter 3: ON LP Fc 100 Hz Q 1\n# note");
  expect(r.skipped).toBe(1);
  expect(r.filters).toEqual([{ freq: 105, gainDb: 5, q: 0.7, type: "lsq" }, { freq: 20000, gainDb: 20, q: 1 }]);
});

test("shelves are written with the names Equalizer APO knows", () => {
  const shelves = [{ freq: 105, q: 0.7, gainDb: 5, type: "lsq" as const }, { freq: 8000, q: 0.7, gainDb: 2, type: "hsq" as const }];
  const text = formatPeq(shelves, 0);
  expect(text).toContain("ON LSC Fc 105 Hz");
  expect(text).toContain("ON HSC Fc 8000 Hz");
  expect(parsePeq(text).filters).toEqual(shelves);
});
