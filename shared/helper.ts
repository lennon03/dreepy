// The volume helper (`Dreepy --volume-helper`, server/volume-helper.ts): shared by the helper, the web version and the extension.
import { EXTENSION_ID } from "./extension";

/** Fixed localhost port of the helper's WebSocket (`/ws`) and `PUT /api/system-volume`. The main app uses 4477. */
export const HELPER_PORT = 4478;

/** Websites that may talk to the helper: the PWA's production domain. More: `--allow-origin=<origin>` or the env var DREEPY_HELPER_ORIGINS (comma separated). */
export const HELPER_PWA_ORIGINS: readonly string[] = ["https://dreepy-inky.vercel.app"];

/** The extension's own origin (id pinned in shared/extension.ts). */
const EXTENSION_ORIGIN = `chrome-extension://${EXTENSION_ID}`;

/** `origin` is the Origin header (null = none, e.g. curl: not allowed, only pages and extensions use the helper). */
export function helperOriginAllowed(origin: string | null, extra: readonly string[] = []): boolean {
  if (!origin) return false;
  return HELPER_PWA_ORIGINS.includes(origin) || extra.includes(origin) || origin === EXTENSION_ORIGIN;
}
