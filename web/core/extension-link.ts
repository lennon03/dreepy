// Web version only: talks to the Chrome extension (extension/). Pushes the user's settings (it keeps a copy for when this page is
// closed), asks for its state and switches live correction. Without the extension, an id (shared/extension.ts) or Chrome's
// messaging this does nothing; failures are ignored.
import type { Mode } from "../../shared/mode";
import { EXTENSION_ID, type ExtensionRequest, type ExtensionStatus, type PushSettings } from "../../shared/extension";
import { isWeb } from "./platform";

export interface Port {
  postMessage(msg: unknown): void;
  disconnect(): void;
  onMessage: { addListener(fn: (msg: unknown) => void): void };
  onDisconnect: { addListener(fn: () => void): void };
}
type ChromeRuntime = {
  sendMessage?: (id: string, msg: unknown, cb?: (reply?: unknown) => void) => void;
  connect?: (id: string, info: { name: string }) => Port;
  lastError?: unknown;
};
/** Chrome gives a page this only when an installed extension lets the page's address in. */
export const extensionRuntime = (): ChromeRuntime | undefined =>
  isWeb && EXTENSION_ID ? (globalThis as { chrome?: { runtime?: ChromeRuntime } }).chrome?.runtime : undefined;

function send(msg: PushSettings | ExtensionRequest): Promise<unknown> {
  return new Promise((resolve) => {
    const rt = extensionRuntime();
    if (!rt?.sendMessage) return resolve(undefined);
    try {
      rt.sendMessage(EXTENSION_ID, msg, (reply) => { resolve(rt.lastError ? undefined : reply); }); // reading lastError silences "extension not installed"
    } catch { resolve(undefined); }
  });
}

/** null: the extension is not installed (or too old to answer). */
export async function extensionRequest(msg: ExtensionRequest): Promise<ExtensionStatus | null> {
  const r = (await send(msg)) as Partial<ExtensionStatus> | undefined;
  return r?.ok && typeof r.version === "string" ? (r as ExtensionStatus) : null;
}

let timer: ReturnType<typeof setTimeout> | null = null;

/** Debounced: sends the latest settings (and the mode) 600 ms after the last change. */
export function pushSettingsToExtension(settings: unknown, mode?: Mode): void {
  if (!extensionRuntime()) return;
  if (timer) clearTimeout(timer);
  const json = JSON.stringify(settings);
  timer = setTimeout(() => {
    timer = null;
    void send({ type: "settings", settings: JSON.parse(json), mode });
  }, 600);
}
