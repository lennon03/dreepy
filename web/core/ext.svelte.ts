// The Chrome extension as the page sees it (web only): whether it is there, its version and its web volume. One store for the mode menu
// and Settings, Mode. Asked at start, on focus, and every 2 s only while something shows it (`watchExtension`).
import { PLAYER_MIN_DB } from "../../shared/defaults";
import type { ExtensionStatus } from "../../shared/extension";
import { extensionRequest } from "./extension-link";
import { isWeb } from "./platform";

/** `status` null: not installed (or too old to answer). `asked`: the first answer is in. */
export const ext = $state({ status: null as ExtensionStatus | null, asked: false });

let lastSet = 0; // a poll must not move the slider while it is dragged
function take(s: ExtensionStatus | null) {
  if (s && s.webVolumeDb !== undefined && Date.now() - lastSet < 1000 && ext.status?.webVolumeDb !== undefined) s = { ...s, webVolumeDb: ext.status.webVolumeDb };
  ext.status = s;
  ext.asked = true;
}

export async function refreshExtension(): Promise<void> {
  if (!isWeb) return;
  take(await extensionRequest({ type: "status" }));
}

export async function setLiveCorrection(on: boolean): Promise<void> { take(await extensionRequest({ type: "live", on })); }

let timer: ReturnType<typeof setTimeout> | null = null, pending: number | null = null;
/** The tabs' own volume (Web volume mode): shown at once, sent at most every ~50 ms. */
export function setWebVolume(db: number): void {
  db = Math.min(0, Math.max(PLAYER_MIN_DB, db));
  lastSet = Date.now();
  if (ext.status) ext.status = { ...ext.status, webVolumeDb: db };
  pending = db;
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    const v = pending;
    pending = null;
    if (v !== null) void extensionRequest({ type: "webVolume", db: v }).then((s) => { if (s && pending === null) take(s); });
  }, 50);
}

let watchers = 0, poll: ReturnType<typeof setInterval> | null = null;
/** Polls every 2 s until the returned stop is called (the Mode page, the open menu). */
export function watchExtension(): () => void {
  void refreshExtension();
  if (!watchers++) poll = setInterval(refreshExtension, 2000);
  return () => { if (!--watchers && poll) { clearInterval(poll); poll = null; } };
}

let started = false;
/** Once, at the page start: asks now and whenever the page gets focus again. */
export function startExtensionWatch(): void {
  if (started || !isWeb) return;
  started = true;
  void refreshExtension();
  addEventListener("focus", () => void refreshExtension());
}
