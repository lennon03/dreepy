// Bit-perfect playback: what the page and the helper say to each other (server/output.ts, helper/Output.cs, helper/bitperfect).
//   GET /api/output                                        -> OutputInfo
//   PUT /api/output                OutputCommand           -> {}
//   PUT /api/output/song?load=&client=&start=&play=1       the body is the song file
//   WS  /ws/output?client=         <- {"type":"output","status":OutputStatus}; when a page's last socket closes, its song stops
// Direct to DAC (OutputInfo.live) uses the same socket, with the same checks:
//                                  -> LiveCommand as text, and the sound as binary messages of 32-bit float, stereo, interleaved,
//                                     little endian, at the rate given by "open" (at most LIVE_MAX_BYTES each)

import type { LiveVolume } from "./direct";

export interface OutputDevice { id: string; name: string }

export interface OutputStatus {
  /** Live sound (Direct to DAC): `position` and `duration` mean nothing then. */
  live?: boolean;
  /** Live sound: from the page to the device, about. */
  delayMs?: number | null;
  underruns?: number;
  /** Live sound: who applies the system volume of the device in use, and that volume. Added by the helper. */
  volume?: LiveVolume;
  /** From the output program to the helper: the opened device's id, the count of openings, and that it waits for the gain. */
  endpoint?: string | null;
  open?: number;
  gainWanted?: boolean;
  /** The system's mixer is in the way after all (Linux, a device that is not ALSA): it applies the system volume. */
  shared?: boolean;
  /** The id the page gave the song; a status for another id is about another page's song. */
  load: string | null;
  state: "idle" | "playing" | "paused" | "ended" | "failed";
  position: number;
  duration: number;
  device: string | null;
  source: { rate: number; bits: number | null; channels: number; codec: string } | null;
  output: { rate: number; bits: number; float: boolean; channels: number } | null;
  /** null: not known yet */
  bitPerfect: boolean | null;
  reason: string | null;
  error: { code: string; message: string } | null;
}

export interface OutputInfo {
  supported: boolean;
  /** This helper can take live sound (Direct to DAC). An older one does not say. */
  live?: boolean;
  /** It keeps the system volume working in Direct to DAC. A helper that does not say is too old for it. */
  liveVolume?: boolean;
  problem: string | null;
  devices: OutputDevice[];
  /** The chosen device's id; null is the system's default. */
  device: string | null;
  status: OutputStatus | null;
}

export type OutputCommand =
  | { cmd: "play" | "pause" | "stop" }
  | { cmd: "seek"; value: number }
  | { cmd: "device"; value: string | null };

export type LiveCommand =
  | { type: "live"; cmd: "open"; id: string; rate: number }
  | { type: "live"; cmd: "play" | "flush" | "close" }
  | { type: "live"; cmd: "idle"; drain?: boolean };

export const LIVE_MAX_BYTES = 65536;
