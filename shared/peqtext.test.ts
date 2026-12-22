import { expect, test } from "bun:test";
import { formatPeq, parsePeq } from "./peqtext";

test("export then import gives the same bands", () => {
  const bands = [{ freq: 450, q: 0.7, gainDb: 2 }, { freq: 7000, q: 1.5, gainDb: -3, enabled: false }, { freq: 1234.56, q: 0.7071, gainDb: -3.456 }];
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

const one = (line: string) => parsePeq(line).filters[0];
test("numbers as other programs write them", () => {
  const f = { freq: 1234.5, gainDb: -3.5, q: 1.41 };
  expect(one("Filter 1: ON PK Fc 1234,5 Hz Gain -3,5 dB Q 1,41")).toEqual(f);
  for (const fc of ["1,237", "1.237", "1\u00a0237", "1237,0"]) expect(one(`Filter  1: ON  PK       Fc   ${fc} Hz  Gain  -3.5 dB  Q  1.41`)).toEqual({ ...f, freq: 1237 });
  expect(one("Filter 1: ON PK Fc 105.250 Hz Gain 1 dB Q 1")!.freq).toBe(105.25);
  expect(parsePeq("Filter 1: ON PK Fc 1.234,5 Hz Gain 1 dB Q 1")).toEqual({ filters: [], preampDb: null, skipped: 1 }); // not guessed
  expect(parsePeq("Preamp: -6,5 dB\nPreamp: -1 dB").preampDb).toBe(-7.5); // they add up
});

test("a shelf with a slope gets the Q and centre Equalizer APO gives it", () => {
  expect(one("Filter 1: ON LSC 12 dB Fc 100 Hz Gain 6 dB")).toEqual({ freq: 100, gainDb: 6, q: 0.707, type: "lsq" });
  expect(one("Filter 1: ON LSC 6 dB Fc 100 Hz Gain 6 dB")).toEqual({ freq: 100, gainDb: 6, q: 0.493, type: "lsq" });
  expect(one("Filter 1: ON HS 12dB Fc 1000 Hz Gain 8 dB")).toEqual({ freq: 794.3, gainDb: 8, q: 0.707, type: "hsq" });
  expect(one("Filter 1: ON LS Fc 100 Hz Gain 6 dB")).toEqual({ freq: 100, gainDb: 6, q: 0.669, type: "lsq" });
});

test("what is not for both ears is skipped, REW's empty places are not counted", () => {
  const f = "Filter 1: ON PK Fc 100 Hz Gain 3 dB Q 1\n";
  const r = parsePeq(`Preamp: -3 dB\nChannel: L\nPreamp: -9 dB\n${f}Channel: R\n${f}Channel: all\n${f}Filter 2: ON None\nGraphicEQ: 20 1; 40 2`);
  expect(r).toEqual({ filters: [{ freq: 100, gainDb: 3, q: 1 }], preampDb: -3, skipped: 3 });
});
