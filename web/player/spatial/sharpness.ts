// The picture's sharpness, lowered in steps on a machine that can not keep up. Only the decision: the room takes the time and draws.

export const STEPS = [1, 0.75, 0.5];
const SLOW_MS = 24;

export interface Sharpness {
  step: number; // of STEPS
  gaps: number[]; span: number; // the window being measured, in ms
  skip: number; // windows still to leave out: opening stutters
  before: number; // the pace before the last step down, while that step is being tried
  settled: boolean;
  pixels: number;
}

export const FRESH: Sharpness = { step: 0, gaps: [], span: 0, skip: 1, before: 0, settled: false, pixels: 0 };

/** The picture now has this many pixels. A change by more than a third (full screen) starts the measuring afresh, at the step it is on. */
export function resized(s: Sharpness, pixels: number): Sharpness {
  return Math.abs(pixels - s.pixels) > s.pixels / 3 ? { ...FRESH, step: s.step, pixels } : s;
}

/** After another picture, `gap` ms after the last one. */
export function paced(s: Sharpness, gap: number): Sharpness {
  if (s.settled) return s;
  if (gap > 1000 || gap < 1) return { ...s, gaps: [], span: 0 }; // it was at rest
  const gaps = [...s.gaps, gap], span = s.span + gap;
  if (gaps.length < 8 || span < 800) return { ...s, gaps, span };
  const pace = gaps.sort((a, b) => a - b)[gaps.length >> 1]!, next = { ...s, gaps: [], span: 0, before: 0 }; // the median: one hiccup is not heard
  if (s.skip > 0) return { ...next, skip: s.skip - 1, before: s.before };
  if (s.before && pace > s.before * 0.9) return { ...next, step: s.step - 1, settled: true }; // it was not the drawing
  if (pace < SLOW_MS || s.step + 1 >= STEPS.length) return next;
  return { ...next, step: s.step + 1, before: pace };
}

/**
 * The Ring's sharpness, in pixels per css pixel. A slow picture is nearly all its pixels, so it goes at once as far down as its time asks,
 * instead of in small steps that each take long to be measured.
 */
export interface Pace { sharp: number; gaps: number[]; span: number; skip: number }

export const RING_FRESH: Pace = { sharp: 2, gaps: [], span: 0, skip: 1 };

/** After another picture, `gap` ms after the one that asked for it (0: it was at rest). `dpr`: the screen's pixels per css pixel. */
export function ringPaced(p: Pace, gap: number, dpr: number): Pace {
  if (gap < 1 || gap > 2000) return { ...p, gaps: [], span: 0 }; // at rest, or the page was hidden
  const gaps = [...p.gaps, gap], span = p.span + gap;
  if (gaps.length < 4 || span < 500) return { ...p, gaps, span };
  const pace = gaps.sort((a, b) => a - b)[gaps.length >> 1]!, next = { ...p, gaps: [], span: 0 };
  if (p.skip > 0) return { ...next, skip: p.skip - 1 };
  const now = Math.min(p.sharp, dpr);
  if (pace <= 21 || now <= 1) return next;
  return { ...next, sharp: Math.max(1, now * Math.max(0.5, Math.sqrt(16.7 / pace))) };
}
