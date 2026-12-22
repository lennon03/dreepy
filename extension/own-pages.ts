// Dreepy's own pages: they already apply the effects, so their tab is never captured (it would be heard with everything twice).
import { HELPER_PWA_ORIGINS } from "../shared/helper";

export const OWN_PAGE = "Dreepy already has its own sound. Use this on other tabs.";

/** The website itself. Not localhost: other players run there too (Jellyfin, Navidrome). */
export function isOwnPage(url: string | undefined): boolean {
  return !!url && URL.canParse(url) && HELPER_PWA_ORIGINS.includes(new URL(url).origin);
}
