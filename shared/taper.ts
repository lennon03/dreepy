// Slider taper even in perceived loudness: loudness doubles every 10 dB (Stevens' power law, the sone scale),
// so a slider position maps to loudness relative to the top, not to dB. Half way = 10 dB below the top,
// a quarter = 20 dB below; the quiet end gets little room, the range people actually use gets most of it.
const rel = (db: number, max: number) => Math.pow(2, (db - max) / 10);

/** dB in [min, max] -> slider position 0..1. */
export function dbToPos(db: number, min: number, max: number): number {
  const lo = rel(min, max);
  return Math.min(1, Math.max(0, (rel(Math.min(max, Math.max(min, db)), max) - lo) / (1 - lo)));
}

/** Slider position 0..1 -> dB in [min, max], rounded to `step` dB. */
export function posToDb(pos: number, min: number, max: number, step = 0.5): number {
  const lo = rel(min, max);
  const db = max + 10 * Math.log2(lo + Math.min(1, Math.max(0, pos)) * (1 - lo));
  return Math.min(max, Math.max(min, Math.round(db / step) * step));
}
