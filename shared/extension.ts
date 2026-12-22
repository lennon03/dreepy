// The link between the web version (PWA) and the Chrome extension (extension/README.md): the PWA pushes the user's settings,
// asks for the extension's state, and reaches the volume helper through it (the system volume, and the helper's own switches).
import type { Mode } from "./mode";
import type { ServerMessage, WindowsVolume } from "./types";

/**
 * Id of the extension (32 letters). Pinned by the `key` in extension/manifest.json, so every unpacked load gets it; the Chrome Web Store
 * assigns its own id: then replace it here (the PWA's push and the helper's allowed origin both follow). See extension/README.md.
 */
export const EXTENSION_ID = "depnoddbcanhpfncccgaineijccpedlg";

/** Sent by the PWA with chrome.runtime.sendMessage(EXTENSION_ID, ...) (externally_connectable), whenever the settings change. */
export interface PushSettings { type: "settings"; settings: unknown; /** The page's current mode (shared/mode.ts). */ mode?: Mode }
/** The other one-off requests; all are answered with ExtensionStatus. */
export type ExtensionRequest = { type: "status" } | { type: "live"; on: boolean } | { type: "webVolume"; db: number };
/** `webVolumeDb`: the tabs' own volume in Web volume mode (0 = 100%); an older extension has none. */
export interface ExtensionStatus { ok: true; version: string; liveCorrection: boolean; tabs: number; webVolumeDb?: number }

/** What the volume helper's GET /api/status answers (the tray helper; the older helper of Linux and macOS has no such route). */
export interface HelperStatus { version: string; autostart: boolean }

export type GlobalPath = "/api/global" | "/api/global/table" | "/api/global/convolution" | "/api/global/output";
export const GLOBAL_PATHS: readonly string[] = ["/api/global", "/api/global/table", "/api/global/convolution", "/api/global/output"];

/** The port named VOLUME_PORT, opened by the PWA's own origin only. Requests carry an id and get a "reply"; "ping" keeps the worker awake. */
export const VOLUME_PORT = "volume";
export type BridgeRequest =
  | { type: "ping" }
  | { type: "set"; id: number; body: { db: number } | { scalar: number } }
  | { type: "status"; id: number }
  | { type: "autostart"; id: number; on: boolean }
  // all system sound (shared/global.ts): the helper's two routes, passed through; the table (about 40 KB) is the only large body
  | { type: "global"; id: number; method: "GET" | "PUT"; path: GlobalPath; body?: unknown };
export type BridgeMessage =
  | Extract<ServerMessage, { type: "windowsVolume" }>
  | { type: "helper"; up: false }
  | Extract<ServerMessage, { type: "global" }> // the helper's global status on connect and on change
  | { type: "reply"; id: number; ok: boolean; status?: HelperStatus; volume?: WindowsVolume; http?: number; data?: unknown };

/** Opened with this address, the tray helper starts (the protocol it registers when installed). */
export const HELPER_LAUNCH_URL = "dreepy-helper:start";
