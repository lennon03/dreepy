// The app has no volume limit unless one is set: 100%, where the website starts at 60%.
import { defaultVolumeLimit } from "../../shared/defaults";

const SETTINGS = "dreepy:settings", DONE = "dreepy.android.limit100";

/** Call before the settings are read. */
export function noVolumeLimit(storage: Pick<Storage, "getItem" | "setItem">): void {
  defaultVolumeLimit(100);
  // The first APK saved the website's 60%, which it could neither show nor act on: raised once. What is set later stays.
  if (storage.getItem(DONE)) return;
  try {
    const s = JSON.parse(storage.getItem(SETTINGS) ?? "null");
    if (s) {
      for (const p of [s, ...(Array.isArray(s.gearProfiles) ? s.gearProfiles : []), ...(Array.isArray(s.profiles) ? s.profiles : [])]) if (p?.volumeWarnPercent === 60) p.volumeWarnPercent = 100;
      storage.setItem(SETTINGS, JSON.stringify(s));
    }
  } catch {} // damaged settings are dealt with where they are read
  storage.setItem(DONE, "1");
}
