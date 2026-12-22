// Set by ear by comparing: two versions are played against the sound at the loud volume, and every answer narrows how much boost a group
// needs. The model of one group: `most` dB at the quiet volume, nothing at the loud one, and a bend for the way between. Pure.
import { combinedResponseDb } from "./math";
import type { Filter } from "./types";

export type Answer = "A" | "B" | "same";
/** One guess and how likely it is. `most` has the sign of the group's gain. */
export interface Guess { most: number; bend: number; w: number }
const BENDS = [0.5, 0.65, 0.8, 1, 1.25, 1.6], STEPS = 48;
const gauss = (x: number, sd: number) => Math.exp((-x * x) / (2 * sd * sd));

/** `now`: the boost in use at the quiet volume, where the search starts. `largest`: the group's own gain. */
export function firstGuesses(now: number, largest: number): Guess[] {
  const sign = largest < 0 ? -1 : 1, start = Math.max(0, now * sign), top = Math.min(20, Math.max(8, 2 * Math.abs(largest), 1.5 * start)), sd = Math.max(2.5, 0.4 * start);
  return Array.from({ length: STEPS + 1 }, (_, i) => (top * i) / STEPS).flatMap((m) => BENDS.map((bend) => ({ most: m * sign + 0, bend, w: gauss(m - start, sd) * gauss(Math.log(bend), 0.35) })));
}
/** `at`: 0 at the loud volume, 1 at the quiet one. */
export const guessAt = (g: Guess, at: number): number => (at <= 0 ? 0 : g.most * Math.min(1, at) ** g.bend);
/** The boost the answers point to, and how unsure it is. */
export function bestAt(guesses: Guess[], at: number): { mean: number; sd: number } {
  let w = 0, a = 0, b = 0;
  for (const g of guesses) { const x = guessAt(g, at); w += g.w; a += g.w * x; b += g.w * x * x; }
  a /= w;
  return { mean: a, sd: Math.sqrt(Math.max(0, b / w - a * a)) };
}
/** Two versions either side of the best guess, as far apart as it is unsure: the smaller boost first. */
export function versions(guesses: Guess[], at: number): [number, number] {
  const { mean, sd } = bestAt(guesses, at), sign = guesses.some((g) => g.most < 0) ? -1 : 1, d = Math.min(5, Math.max(1.5, 1.1 * sd)), low = Math.max(0, mean * sign - d);
  return [low * sign + 0, (low + 2 * d) * sign];
}
/** How likely `answer` is when `right` is the boost that sounds right. Nobody answers perfectly, so no answer rules anything out. */
function chance(answer: Answer, a: number, b: number, right: number): number {
  const x = (Math.abs(b - right) - Math.abs(a - right)) / 1.8, same = 0.4 * Math.exp(-x * x);
  if (answer === "same") return 0.03 + 0.94 * same;
  const forA = 1 / (1 + Math.exp(-1.6 * x));
  return 0.03 + 0.94 * (1 - same) * (answer === "A" ? forA : 1 - forA);
}
export function narrow(guesses: Guess[], at: number, a: number, b: number, answer: Answer): Guess[] {
  const next = guesses.map((g) => ({ ...g, w: g.w * chance(answer, a, b, guessAt(g, at)) })), sum = next.reduce((n, g) => n + g.w, 0);
  for (const g of next) g.w /= sum;
  return next;
}
/** The questions: every group in turn, mostly at the quiet volume, where the boost matters most. `at` as in guessAt(). */
export function plan(groups: string[]): { group: string; at: number }[] {
  return (groups.length > 3 ? [1, 0.5] : [1, 1, 0.5, 1]).flatMap((at) => groups.map((group) => ({ group, at })));
}

const FREQS = Array.from({ length: 40 }, (_, i) => 30 * 500 ** (i / 39));
/** What the ear gets of ordinary music in each band: about even up to 200 Hz, less above, weighted as in loudness measurements. */
const WEIGHTS = FREQS.map((f) => (f * f / (f * f + 120 * 120)) ** 2 * (f > 1500 ? 1.8 : 1) * Math.min(1, (200 / f) ** 0.8));
/** About how much louder these filters make music, in dB, so that two versions can be compared at the same loudness. */
export function louderBy(filters: Filter[], sampleRate: number): number {
  const db = combinedResponseDb(filters, FREQS, sampleRate);
  let on = 0, off = 0;
  WEIGHTS.forEach((w, i) => { off += w; on += w * 10 ** (db[i]! / 10); });
  return 10 * Math.log10(on / off);
}
