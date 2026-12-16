// The messages between popup, service worker and offscreen document (chrome.runtime.sendMessage).
// The PWA's push (externally_connectable) is `PushSettings` in shared/extension.ts.
import type { Settings } from "../shared/types";
import type { LiveReadings } from "../web/core/engine";

/** What the offscreen document uses for every tab: the user's settings (from the PWA, or the saved copy) and the live-correction switch. */
export interface Config { settings: Settings; liveCorrection: boolean }

export type ToBackground = { type: "start"; tabId: number } | { type: "offscreen-idle" };
export type ToOffscreen =
  | { target: "offscreen"; type: "capture"; tabId: number; streamId: string; config: Config }
  | { target: "offscreen"; type: "stop"; tabId: number }
  | { target: "offscreen"; type: "settings"; settings: Settings }
  | { target: "offscreen"; type: "live"; on: boolean }
  | { target: "offscreen"; type: "status"; tabId: number };
export type ToPopup = { target: "popup"; type: "ended"; tabId: number } | { target: "popup"; type: "error"; tabId: number; message: string };

/** The offscreen document's answer to "status", polled by the open popup. */
/** volumeDb: the system volume the level is computed with, null when the capture has none from the helper (counted as 0 dB). */
export interface Status { readings: LiveReadings | null; volumeDb: number | null }
