import { expect, test } from "bun:test";
import { dominantColor, toneColor } from "./color";

const rgba = (pixels: [number, number, number, number][]) => pixels.flatMap(([r, g, b, n]) => Array.from({ length: n }, () => [r, g, b, 255]).flat());

// the two tests of Hummingbird's managed_image.rs
test("picks the majority hue over grey", () => {
  const [r, g, b] = dominantColor(rgba([[200, 30, 30, 30], [128, 128, 128, 60], [30, 30, 200, 10]]))!;
  expect(r > 0.7 && g < 0.2 && b < 0.2).toBe(true);
});
test("a grey picture gives its average", () => {
  const [r, g, b] = dominantColor(rgba([[100, 100, 100, 16]]))!;
  expect(Math.abs(r - g) < 0.01 && Math.abs(g - b) < 0.01).toBe(true);
});
test("nothing opaque gives nothing", () => expect(dominantColor([9, 9, 9, 0])).toBeNull());

test("the tone is dark and calm whatever the colour", () => {
  expect(toneColor([1, 0, 0])).toBe("hsl(0 55% 24%)");
  expect(toneColor([0, 0, 0])).toBe("hsl(0 0% 13%)");
  expect(toneColor([1, 1, 1])).toBe("hsl(0 0% 24%)");
});
