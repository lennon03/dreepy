// Cover thumbnails of the web version: which size, the cache key, and a small queue that makes them a few at a time (newest request first).
/** The sizes (px) a thumbnail is made at. 96 is for rows and small tiles, 256 for album tiles, 512 for the big views, all at 2x. */
export const THUMB_SIZES = [96, 256, 512] as const;
/** A cover file this small is shown as it is: a thumbnail would not be smaller. */
export const MIN_THUMB_BYTES = 40_000;

/** The thumbnail size for a tile of `cssPx` (grid tiles pass 256) at this pixel ratio: the smallest that is at most 15% blurry, the biggest at most. */
export function pickSize(cssPx: number, dpr: number): number {
  const need = cssPx * Math.min(2, Math.max(1, dpr)) * 0.85;
  return THUMB_SIZES.find((s) => s >= need) ?? THUMB_SIZES[THUMB_SIZES.length - 1]!;
}

export const thumbKey = (artKey: string, size: number) => `${artKey}@${size}`;
/** The cover key and size of a thumbnail key (the size is after the last "@", the cover key may hold one). */
export function parseThumbKey(key: string): { artKey: string; size: number } | null {
  const i = key.lastIndexOf("@");
  const size = Number(key.slice(i + 1));
  return i > 0 && THUMB_SIZES.includes(size as never) ? { artKey: key.slice(0, i), size } : null;
}

export interface Job<T> { done: Promise<T>; cancel(): void }
/**
 * Runs `limit` jobs at once. The job added last starts first (it is what is on screen now while scrolling).
 * Adding a key that is waiting or running shares it; a waiting job nobody wants any more is dropped (its `done` never settles).
 */
export function makeQueue<T>(limit: number) {
  interface Item { key: string; run: () => Promise<T>; wants: number; started: boolean; ok: (v: T) => void; no: (e: unknown) => void; done: Promise<T> }
  const items = new Map<string, Item>();
  const waiting: Item[] = [];
  let running = 0;
  function pump() {
    while (running < limit && waiting.length) {
      const it = waiting.pop()!;
      it.started = true; running++;
      it.run().then(it.ok, it.no).finally(() => { running--; items.delete(it.key); pump(); });
    }
  }
  return {
    add(key: string, run: () => Promise<T>): Job<T> {
      let it = items.get(key);
      if (!it) {
        const n = { key, run, wants: 0, started: false } as Item;
        n.done = new Promise<T>((ok, no) => { n.ok = ok; n.no = no; });
        items.set(key, n); waiting.push(n);
        it = n;
      } else if (!it.started) { waiting.splice(waiting.indexOf(it), 1); waiting.push(it); } // wanted again: first in line
      it.wants++;
      const mine = it;
      let off = false;
      pump();
      return { done: mine.done, cancel() { if (off) return; off = true; if (--mine.wants <= 0 && !mine.started) { waiting.splice(waiting.indexOf(mine), 1); items.delete(mine.key); } } };
    },
    get size() { return items.size; },
  };
}
