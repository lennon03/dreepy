import { helper } from "./helper.svelte";
import { usesSystemVolume } from "./mode.svelte";

// Desktop app (Bun server on this PC) or the web version (PWA, no server). The one flag for every difference:
// the web build defines __DREEPY_WEB__ (build-pwa.ts); the desktop build leaves it out.
export const isWeb: boolean = typeof __DREEPY_WEB__ !== "undefined" && __DREEPY_WEB__ === true;

/** What each version has. Flip these here when a feature moves to the other version. */
export const features = {
  /** High / Mid / Low / custom gain (the preamp) in the player bar and under Gear & volume. */
  gainModes: true,
  /** The app updates itself (desktop). The web version is new on every reload. */
  updates: !isWeb,
  /** The system volume can be read (desktop; on the web only while the helper runs and the mode follows the system volume, so this is reactive). Shown in the player bar tooltip; the player volume slider stays the control. */
  get systemVolume(): boolean { return !isWeb || (helper.connected && usesSystemVolume()); },
};
