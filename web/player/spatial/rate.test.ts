import { expect, test } from "bun:test";
import { due } from "./rate";

/** Pictures a second on a display of `hz`, its frames a little uneven. */
function pictures(hz: number): number {
  const gaps: number[] = [];
  let last = 0, now = 0, drawn = 0;
  for (let i = 0; i < hz * 10; i++) {
    const gap = 1000 / hz + (i % 3 - 1) * 0.2;
    now += gap;
    gaps.push(gap);
    if (gaps.length > 30) gaps.shift();
    if (due(gaps, now - last)) { last = now; drawn++; }
  }
  return drawn / 10;
}

test("60, 75 and 90 Hz draw every frame, 120 and 144 every second, 240 every fourth", () => {
  for (const [hz, want] of [[60, 60], [75, 75], [90, 90], [120, 60], [144, 72], [240, 60]] as const) expect(Math.abs(pictures(hz) - want)).toBeLessThan(2);
});

test("a machine whose frames all come late draws every one", () => {
  expect(due(Array(30).fill(33), 33)).toBe(true);
  expect(due([...Array(27).fill(16.7), 100, 100, 100], 16.7)).toBe(true);
});
