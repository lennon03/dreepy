import { helper } from "./helper.svelte";
import { direct } from "./direct.svelte";
import { usesSystemVolume } from "./mode.svelte";

/** What this version has, when it varies. */
export const features = {
  /** The system volume can be read: only while the helper runs and the system volume is followed, so this is reactive. Shown in the player bar tooltip; the player volume slider stays the control. */
  get systemVolume(): boolean { return helper.connected && usesSystemVolume() && !direct.shifted; },
};
