import { expect, test } from "bun:test";
import { RING_FRESH, ringPaced, type Pace, FRESH, paced, resized, STEPS, type Sharpness } from "./sharpness";

/** Every state on the way through `n` pictures `gap(i)` ms apart. */
function run(s: Sharpness, n: number, gap: (i: number, s: Sharpness) => number): Sharpness[] {
  const all = [s];
  for (let i = 0; i < n; i++) all.push((s = paced(s, gap(i, s))));
  return all;
}
const inRange = (all: Sharpness[]) => all.every((s) => STEPS[s.step] !== undefined);

test("slow gaps that do not improve: one step is tried, taken back, and it rests", () => {
  const all = run(FRESH, 1000, () => 100);
  expect(inRange(all)).toBe(true);
  expect(Math.max(...all.map((s) => s.step))).toBe(1);
  expect(all.at(-1)).toMatchObject({ step: 0, settled: true });
});

test("drawing that gets faster with each step goes to the lowest one and stays", () => {
  const all = run(FRESH, 1000, (_, s) => [100, 60, 30][s.step]!);
  expect(inRange(all)).toBe(true);
  expect(all.at(-1)).toMatchObject({ step: 2, settled: false });
});

test("one 700 ms gap among 16 ms gaps changes nothing", () => {
  expect(run(FRESH, 500, (i) => (i === 100 ? 700 : 16)).every((s) => s.step === 0 && !s.settled)).toBe(true);
});

test("slower than 4 pictures a second still helps; the first window and pauses do not count", () => {
  expect(run(FRESH, 8, () => 400).at(-1)!.step).toBe(0);
  expect(run(FRESH, 16, () => 400).at(-1)!.step).toBe(1);
  expect(run(FRESH, 100, () => 5000).at(-1)!.step).toBe(0);
});

test("a big change of size starts the measuring afresh, a small one does not", () => {
  const settled = run(resized(FRESH, 500_000), 1000, () => 100).at(-1)!;
  expect(resized(settled, 600_000)).toBe(settled);
  expect(resized(settled, 2_000_000)).toEqual({ ...FRESH, step: settled.step, pixels: 2_000_000 });
});

test("the Ring goes down at once as far as a slow picture asks, after a window that is left out", () => {
  const run = (p: Pace, gap: number, n: number, dpr = 2) => { for (let i = 0; i < n; i++) p = ringPaced(p, gap, dpr); return p; };
  expect(run(RING_FRESH, 100, 5).sharp).toBe(2); // the first window: opening stutters
  expect(run(RING_FRESH, 100, 10).sharp).toBe(1); // then half at once, and never below 1
  expect(run(RING_FRESH, 33, 40).sharp).toBeCloseTo(2 * Math.sqrt(16.7 / 33), 5);
  expect(run(RING_FRESH, 16.7, 1000).sharp).toBe(2);
  expect(run(RING_FRESH, 14, 1000).sharp).toBe(2);
});

test("one hiccup, rest and a hidden page do not lower the Ring's sharpness", () => {
  let p: Pace = RING_FRESH;
  for (const gap of [...Array(100).fill(16.7), 700, ...Array(100).fill(16.7), 0, 5000, ...Array(100).fill(16.7)]) p = ringPaced(p, gap, 2);
  expect(p.sharp).toBe(2);
});
