import { helper } from "./helper.svelte";
import { host } from "./host";
import { usesSystemVolume } from "./mode.svelte";

/** What this version has, when it varies. */
export const features = {
  /** The system volume can be read: only while the helper runs and the system volume is followed, so this is reactive. Shown in the player bar tooltip; the player volume slider stays the control. */
  get systemVolume(): boolean { return helper.connected && usesSystemVolume(); },
  /** The system volume is known. In the Android app it is read and can never be set. */
  get volumeRead(): boolean { return this.systemVolume || (host.app && usesSystemVolume()); },
  get volumeName(): string { return host.app ? "phone volume" : "system volume"; },
  get volumeLabel(): string { return host.app ? "Phone volume" : "System volume"; },
};
