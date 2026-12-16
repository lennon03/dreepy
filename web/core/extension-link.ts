// Web version only: pushes the user's settings to the Chrome extension (extension/), which keeps a copy for when this page is closed.
// Without the extension, an id (shared/extension.ts) or Chrome's messaging this does nothing; failures are ignored.
import { EXTENSION_ID, type PushSettings } from "../../shared/extension";
import { isWeb } from "./platform";

type ChromeRuntime = { sendMessage?: (id: string, msg: unknown, cb?: () => void) => void; lastError?: unknown };
const runtime = (): ChromeRuntime | undefined => (globalThis as { chrome?: { runtime?: ChromeRuntime } }).chrome?.runtime;

let timer: ReturnType<typeof setTimeout> | null = null;

/** Debounced: sends the latest settings 600 ms after the last change. */
export function pushSettingsToExtension(settings: unknown): void {
  if (!isWeb || !EXTENSION_ID || !runtime()?.sendMessage) return;
  if (timer) clearTimeout(timer);
  const json = JSON.stringify(settings);
  timer = setTimeout(() => {
    timer = null;
    try {
      const rt = runtime()!;
      const msg: PushSettings = { type: "settings", settings: JSON.parse(json) };
      rt.sendMessage!(EXTENSION_ID, msg, () => { void rt.lastError; }); // reading lastError silences "extension not installed"
    } catch { /* not there */ }
  }, 600);
}
