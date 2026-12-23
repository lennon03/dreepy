// No more pictures than needed: a display that refreshes 120 times a second or more gets every second, third or fourth one, 60 to 90 a
// second. Pure; monitor.svelte.ts takes the times.

/** How often the display refreshes (ms), from the gaps between animation frames: the smallest that is usual. 0 while too few are known. */
export function refresh(gaps: readonly number[]): number {
  return gaps.length < 10 ? 0 : [...gaps].sort((a, b) => a - b)[gaps.length >> 3]!;
}

/** Whether to draw at a frame that comes `since` ms after the last picture. */
export function due(gaps: readonly number[], since: number): boolean {
  const gap = refresh(gaps), n = gap ? Math.max(1, Math.floor(1000 / gap / 60 + 0.1)) : 1;
  return n === 1 || since > (n - 0.5) * gap; // by time: after a late frame the next one is drawn
}
