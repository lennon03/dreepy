import { gainScale } from "../../shared/gain";
// Desktop app (Bun server on this PC) or the web version (PWA, no server). The one flag for every difference:
// the web build defines __DREEPY_WEB__ (build-pwa.ts); the desktop build leaves it out.
export const isWeb: boolean = typeof __DREEPY_WEB__ !== "undefined" && __DREEPY_WEB__ === true;

gainScale.fixed = !isWeb; // desktop: High / Mid / Low are fixed preamp steps

/** What each version has. Flip these here when a feature moves to the other version. */
export const features = {
  /** High / Mid / Low / custom gain (the preamp) in the player bar and under Gear & volume. */
  gainModes: true,
  /** The player volume slider and "Make it loud" (web). The desktop has the system volume and fixed gain steps; its volume icon opens the gain settings. */
  volumeSlider: isWeb,
  /** The app updates itself (desktop). The web version is new on every reload. */
  updates: !isWeb,
  /** The system volume can be read (desktop). A page never sees it. */
  systemVolume: !isWeb,
};
