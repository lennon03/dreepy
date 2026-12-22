import { describe, expect, test } from "bun:test";
import { BOOST_CURVES, extend, fitShape, shape, widestGap } from "./boostcurves";
import { earFit } from "./math";
import type { CurveKind, CurveParams } from "./types";

const us = [0, 0.2, 0.4, 0.6, 0.8, 1];
const known: [CurveKind, CurveParams][] = [
  ["power", { exponent: 1.6 }], ["linear", { offset: 0.3 }], ["classic", { offset: 0.2, exponent: 2.2 }], ["natural", { offset: 0.1, decay: 5 }],
  ["synchronous", { center: 0.4, gamma: 8, smooth: 0.5 }], ["jump", { threshold: 0.5, smooth: 0.5 }], ["steady", {}], ["fast", {}],
];

describe("boost curve fit", () => {
  test("every shape is 1 at Full at", () => {
    for (const c of BOOST_CURVES) expect(shape(c.kind, {}, 1)).toBeCloseTo(1, 9);
  });
  test.each(known)("%s: points from a known curve come back within 0.1 dB", (kind, params) => {
    const pts = us.map((u) => ({ u, b: 7 * shape(kind, params, u) }));
    const f = fitShape(kind, pts)!;
    expect(f.gain).toBeCloseTo(7, 1);
    for (const p of pts) expect(Math.abs(f.gain * shape(kind, f.params, p.u) - p.b)).toBeLessThan(0.1);
  });
  test("look up table goes through every point", () => {
    const pts = [{ u: 0, b: 0 }, { u: 0.5, b: 6 }, { u: 1, b: 4 }];
    const f = fitShape("lut", pts)!;
    expect(f.gain).toBe(6);
    for (const p of pts) expect(f.gain * shape("lut", f.params, p.u)).toBeCloseTo(p.b, 3);
  });
  test("earFit: same level twice is averaged, other kinds give their params", () => {
    const f = earFit([{ levelDb: 54, boost: 8 }, { levelDb: 62, boost: 3 }, { levelDb: 62, boost: 5 }], 67)!;
    expect(f.exact).toBe(true);
    expect(f.gainDb).toBeCloseTo(8, 1);
    const n = earFit([{ levelDb: 54, boost: 8 }, { levelDb: 62, boost: 6 }], 67, "natural")!;
    expect(n).toMatchObject({ kind: "natural", exact: true, power: null });
    expect(n.params!.decay).toBeGreaterThan(0);
  });
  test("power: a boost chosen at flat moves the start, otherwise it stays at 0", () => {
    expect(earFit([{ levelDb: 54, boost: 8 }, { levelDb: 60, boost: 4 }, { levelDb: 64, boost: 2 }], 67)!.params!.outOffset).toBe(0);
    const f = earFit([{ levelDb: 54, boost: 8 }, { levelDb: 60, boost: 4 }, { levelDb: 67, boost: 2 }], 67)!;
    expect(f.params!.outOffset).toBeCloseTo(0.25, 1);
    expect(f.exact).toBe(true);
  });
  test.each([["power", { exponent: 1.6 }], ["power", { exponent: 1.2, outOffset: 0.3 }], ["linear", { offset: 0.3 }], ["classic", { offset: 0.2, exponent: 2 }], ["steady", {}]] as [CurveKind, CurveParams][])("%s goes on past its end and keeps what was before it", (kind, params) => {
    const e = extend(kind, params, 1.5)!;
    for (const u of us) expect(e.factor * shape(kind, e.params, u / 1.5)).toBeCloseTo(shape(kind, params, u), 6);
    expect(e.factor).toBeGreaterThan(1);
  });
  test("the next dot goes in the widest gap", () => {
    expect(widestGap([54, 58], 50, 90, 6)).toBe(74);
    expect(widestGap([54, 82], 50, 90, 6)).toBe(68);
    expect(widestGap([54, 60, 66], 50, 70, 6)).toBeNull();
  });
});
