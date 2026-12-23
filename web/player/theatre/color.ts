// The colour theatre mode paints behind everything, from Hummingbird: src/ui/components/managed_image.rs (dominant_color_from_bgra, lines 500 to 604)
// and src/ui/theater/background.rs (tone_for_theme, its dark branch). Pure.
const BUCKETS = 24;

/** Pixels grouped by hue, weighted by how colourful they are; the heaviest group's average, or the plain average of a grey picture.
 *  `px` is RGBA bytes; the result is 0..1, null when nothing is opaque. */
export function dominantColor(px: ArrayLike<number>): [number, number, number] | null {
  const sums = Array.from({ length: BUCKETS }, () => [0, 0, 0, 0]); // weight, r, g, b
  const plain = [0, 0, 0, 0];
  let colorful = 0;
  for (let i = 0; i + 3 < px.length; i += 4) {
    if (px[i + 3]! < 128) continue;
    const r = px[i]! / 255, g = px[i + 1]! / 255, b = px[i + 2]! / 255;
    plain[0]! += 1; plain[1]! += r; plain[2]! += g; plain[3]! += b;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), chroma = max - min;
    if (chroma < 0.08) continue;
    const hue = (max === r ? (((g - b) / chroma) % 6 + 6) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4) / 6;
    const weight = chroma * Math.max(0.2, 1 - Math.abs(max + min - 1)); // near-black and near-white say little about the art
    colorful += weight;
    const s = sums[Math.min(BUCKETS - 1, Math.floor(hue * BUCKETS))]!;
    s[0]! += weight; s[1]! += r * weight; s[2]! += g * weight; s[3]! += b * weight;
  }
  if (!plain[0]) return null;
  // smoothed across neighbouring hues, so a gradient is not split between two groups
  const around = (i: number) => sums[(i + BUCKETS - 1) % BUCKETS]![0]! * 0.5 + sums[i]![0]! + sums[(i + 1) % BUCKETS]![0]! * 0.5;
  let at = 0;
  for (let i = 1; i < BUCKETS; i++) if (around(i) >= around(at)) at = i;
  const s = sums[at]!;
  const from = s[0]! > 0 && colorful / plain[0] > 0.02 ? s : plain;
  return [from[1]! / from[0]!, from[2]! / from[0]!, from[3]! / from[0]!];
}

/** A deep shade of the colour, so the light text stays readable on it: lightness 0.13 to 0.24, saturation at most 0.55. */
export function toneColor([r, g, b]: [number, number, number]): string {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const h = d === 0 ? 0 : (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
  const pct = (x: number) => +(x * 100).toFixed(2);
  return `hsl(${+h.toFixed(2)} ${pct(Math.min(s, 0.55))}% ${pct(Math.min(0.24, Math.max(0.13, l)))}%)`;
}
