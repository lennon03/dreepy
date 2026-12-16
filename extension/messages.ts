// The messages between popup, service worker and offscreen document (chrome.runtime.sendMessage).
// The PWA's push (externally_connectable) is `PushSettings` in shared/extension.ts.
import type { Mode } from "../shared/mode";
import type { Settings } from "../shared/types";
import type { LiveReadings } from "../web/core/engine";

/** What the offscreen document uses for every tab: the user's settings (from the PWA, or the saved copy), the live-correction switch,
 * the page's mode (null: it never pushed one) and the web volume (dB, 0 = 100%). */
export interface Config { settings: Settings; liveCorrection: boolean; mode: Mode | null; webVolumeDb: number }

export type ToBackground = { type: "start"; tabId: number } | { type: "offscreen-idle" };
export type ToOffscreen =
  | { target: "offscreen"; type: "capture"; tabId: number; streamId: string; config: Config }
  | { target: "offscreen"; type: "stop"; tabId: number }
  | { target: "offscreen"; type: "settings"; settings: Settings }
  | { target: "offscreen"; type: "live"; on: boolean }
  | { target: "offscreen"; type: "mode"; mode: Mode }
  | { target: "offscreen"; type: "webVolume"; db: number }
  | { target: "offscreen"; type: "status"; tabId: number };
export type ToPopup = { target: "popup"; type: "ended"; tabId: number } | { target: "popup"; type: "error"; tabId: number; message: string };

/** The offscreen document's answer to "status", polled by the open popup. */
/** volumeDb: the system volume the level is computed with, null when the capture has none from the helper (counted as 0 dB).
 * source: what the tab's volume follows, the system volume or the web volume. globalOn: Whole computer is applying, this tab is left alone. */
export interface Status { readings: LiveReadings | null; volumeDb: number | null; source: "web" | "system"; globalOn: boolean }
