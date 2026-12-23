// What Pure may be said to do for the song on the DAC.
import type { Status } from "./usb.svelte";

/**
 * The file's integer samples arrive as they are: 16 and 24 bits (tested through the chain and Pcm.java), at the file's rate. A float
 * holds 24 bits, so a 32-bit file does not; lossy and float files have no integer samples.
 */
export const exact = (s: Status | null, contextRate: number): boolean =>
  !!s && (s.sourceBits === 16 || s.sourceBits === 24) && (s.bits ?? 0) >= s.sourceBits && s.rate === contextRate;

/** "bit-perfect" also needs the route's word: Android's mixer confirmed, or the DAC said the rate back. */
export const bitPerfect = (s: Status | null, contextRate: number): boolean =>
  exact(s, contextRate) && !!(s!.route === "usb" ? s!.confirmed : s!.bitPerfect);
