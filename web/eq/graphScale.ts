// The pure rules of the graphs: the dB scale of "by volume", which marker names fit under an axis, and how a boost is written.

/** The margins left and right of every plot, so a slider under it lines up with it. */
export const PL = 34, PR = 16;

export interface DbScale { low: number; top: number; step: number }

/** 0 to +12 dB, whatever the boost; 15, 20 or 30 (then tens) only when a boost is larger. Below 0 only for cuts, in the same steps. */
export function dbScale(values: number[]): DbScale {
  const v = values.filter(Number.isFinite), max = Math.max(0, ...v), min = Math.min(0, ...v);
  const top = [12, 15, 20, 30].find((t) => max <= t + 0.05) ?? Math.ceil(max / 10) * 10;
  const step = top === 12 ? 3 : top >= 30 ? 10 : 5;
  return { low: min < -0.05 ? -Math.ceil((-min - 0.05) / step) * step : 0, top, step };
}

/** A tick of the dB axis, with a real minus sign. */
export const dbTick = (v: number) => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : "0");
/** A boost as written above the graphs: "+9.7", "−2.0", "0". */
export const signed = (v: number) => (!Number.isFinite(v) ? "-" : Math.abs(v) < 0.05 ? "0" : `${v > 0 ? "+" : "−"}${Math.abs(v).toFixed(1)}`);

export interface FittedName { i: number; text: string; x: number; row: number }

/**
 * Which marker names are written under an axis: at most two rows, centred under their place and kept between `left` and `right`.
 * The current marker's goes first (it always shows), then the loudest, the quietest and the others; one that does not fit stays a tick.
 * `marks` are quietest first, `at` in px; `current` is -1 for none; a name longer than `cut` is shortened.
 */
export function fitNames(marks: { name: string; at: number }[], current: number, left: number, right: number, cut: number): FittedName[] {
  const order = [current, marks.length - 1, 0, ...marks.keys()].filter((v, i, a) => v >= 0 && v < marks.length && a.indexOf(v) === i);
  const put: (FittedName & { half: number })[] = [];
  for (const i of order) {
    const m = marks[i]!, text = m.name.length > cut ? `${m.name.slice(0, cut - 1)}…` : m.name;
    const half = text.length * 3.35 + 2, x = Math.min(right - half, Math.max(left + half, m.at));
    const row = [0, 1].find((r) => put.every((q) => q.row !== r || Math.abs(q.x - x) > q.half + half + 8));
    if (row !== undefined) put.push({ i, text, x, row, half });
  }
  return put.map(({ half: _, ...n }) => n).sort((a, b) => a.i - b.i);
}

/** The marker last passed going up (-1 below the quietest). `dbs` are quietest first. */
export const passedMark = (dbs: number[], db: number) => dbs.findLastIndex((m) => db >= m - 0.05);
/** How long a marker name may be, by the width it is written in. */
export const nameCut = (width: number) => (width < 400 ? 16 : 24);
