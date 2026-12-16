// The messages between popup, service worker and offscreen document (chrome.runtime.sendMessage), and the worklet's port.
import type { LoudnessConfig } from "../shared/loudness";
import type { IsoEqTable } from "../shared/loudness";

/** The settings the popup changes; everything else comes from LIVE_DEFAULTS. */
export type Settings = Partial<LoudnessConfig>;

export type ToBackground = { type: "start"; tabId: number } | { type: "offscreen-idle" };
export type ToOffscreen =
  | { target: "offscreen"; type: "capture"; tabId: number; streamId: string; config: LoudnessConfig }
  | { target: "offscreen"; type: "stop"; tabId: number }
  | { target: "offscreen"; type: "config"; config: LoudnessConfig };
export type ToPopup = { target: "popup"; type: "telemetry"; tabId: number; t: Telemetry } | { target: "popup"; type: "ended"; tabId: number } | { target: "popup"; type: "error"; tabId: number; message: string };

/** Sent from the worklet about 20 times a second. */
export interface Telemetry {
  lufs: number; // NO_READING (-99) before the first valid reading
  phon: number;
  /** Applied gain of each EQ band, in dB (low shelf, mid peak, high shelf, mud dip for the 3-band EQ). */
  gainsDb: number[];
  bassToMidDb: number;
  bassScale: number;
  limiterDb: number; // gain reduction, 0 or negative
  held: boolean; // Silence Hold is freezing the reading
}

/** Main thread to worklet. */
export type ToWorklet = { type: "config"; config: LoudnessConfig; table: IsoEqTable };
