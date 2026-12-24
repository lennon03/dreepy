// The five densities of the phone's lists, as boxes: where each cell lies and, inside it, its cover and its text. Zooming
// moves boxes between two of them, so it is only transforms and opacity, whatever the length of the list.

import type { IconName } from "../../player/ui/icons";
import type { Track } from "../../../shared/types";

/** What one item of a list shows and does, whatever the density. */
export interface Cell {
  title: string; sub?: string; art?: number | null; icon?: IconName; /** In the cover's place (an album's track number). */ number?: number; round?: boolean; current?: boolean; spatial?: boolean;
  pick: () => void; menu?: (e: MouseEvent) => void;
  /** Its songs: what selecting it adds. Without, it cannot be selected. */
  tracks?: () => Track[];
}

export const LEVELS = ["Large covers", "Covers and names", "List", "Text only", "Two columns"];
export const PAD = 8;

export interface Layout {
  cols: number; cellW: number; rowH: number;
  cover: { x: number; y: number; s: number; o: number };
  text: { x: number; y: number; w: number; o: number };
  /** The row has its own more button (the grids open the menu by holding). */
  more: boolean;
}

export function layout(level: number, width: number): Layout {
  const w = Math.max(0, width - PAD * 2);
  const cols = level === 0 || level === 4 ? 2 : level === 1 ? 3 : 1;
  const cellW = w / cols;
  if (level <= 1) {
    const s = Math.max(0, cellW - 8);
    return { cols, cellW, rowH: cellW + (level ? 44 : 0), cover: { x: 4, y: 4, s, o: 1 }, text: { x: 4, y: s + 8, w: s, o: level }, more: false };
  }
  if (level === 2) return { cols, cellW, rowH: 64, cover: { x: 8, y: 8, s: 48, o: 1 }, text: { x: 70, y: 13, w: cellW - 70 - 44, o: 1 }, more: true };
  return { cols, cellW, rowH: 48, cover: { x: 8, y: 18, s: 12, o: 0 }, text: { x: 8, y: 5, w: cellW - 16 - (level === 3 ? 36 : 0), o: 1 }, more: level === 3 };
}

export const originOf = (l: Layout, i: number) => ({ x: PAD + (i % l.cols) * l.cellW, y: Math.floor(i / l.cols) * l.rowH });
export const heightOf = (l: Layout, n: number) => Math.ceil(n / l.cols) * l.rowH;
/** The items between two heights of the list, with `over` rows to spare. */
export function range(l: Layout, n: number, top: number, bottom: number, over = 3): [number, number] {
  if (!l.rowH) return [0, 0];
  return [Math.max(0, (Math.floor(top / l.rowH) - over) * l.cols), Math.min(n, (Math.ceil(bottom / l.rowH) + over) * l.cols)];
}
/** The item under a point of the list. */
export function itemAt(l: Layout, n: number, x: number, y: number) {
  const col = Math.min(l.cols - 1, Math.max(0, Math.floor((x - PAD) / (l.cellW || 1))));
  return Math.min(n - 1, Math.max(0, Math.floor(y / (l.rowH || 1)) * l.cols + col));
}
/** Where the other layout scrolls so that item `a` stays where it is on screen. */
export function keepInPlace(from: Layout, to: Layout, a: number, scroll: number, n: number, head: number, view: number) {
  const y = originOf(to, a).y - (originOf(from, a).y - scroll);
  return Math.min(Math.max(0, head + heightOf(to, n) - view), Math.max(0, y));
}

export const mix = (a: number, b: number, p: number) => a + (b - a) * p;
/** One pinch step: fingers apart (ratio above 1) goes to the bigger layout. p is how far along, 0 to 1. */
export function pinchStep(ratio: number, level: number): { to: number; p: number } {
  const to = ratio > 1 ? level - 1 : level + 1;
  if (to < 0 || to >= LEVELS.length || ratio === 1) return { to: level, p: 0 };
  return { to, p: Math.min(1, ratio > 1 ? (ratio - 1) / 0.5 : (1 - ratio) / 0.3) };
}
