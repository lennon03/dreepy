// The current route, kept in step with the address bar. Moving between the hub and the guide stays in the page (`go`, `follow`);
// the player and the settings are always a full page load (`fullLoad`), so their start-up (the helper link, the store) never meets a page that started without it.
import { fullLoad, parseRoute, type Route } from "./router";

export const route = $state<{ now: Route }>({ now: parseRoute(location.pathname) });

addEventListener("popstate", () => { route.now = parseRoute(location.pathname); scrollTo(0, 0); });

/** Moves to a path of the app (hub or guide) without reloading. */
export function go(path: string): void {
  if (path === location.pathname + location.hash) return;
  history.pushState(null, "", path);
  route.now = parseRoute(path);
}

/** Click handler for links inside the page: plain left clicks on app paths use `go`; the player, the settings, new tabs and other links work as usual. */
export function follow(e: MouseEvent): void {
  const a = (e.target as Element | null)?.closest?.("a");
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const href = a.getAttribute("href");
  if (!href || a.target || a.hasAttribute("download") || !href.startsWith("/") || href.startsWith("//")) return;
  if (fullLoad(href) || /^\/(docs-img|data|icon)/.test(href)) return;
  e.preventDefault();
  go(href);
}

/** The installed app opens straight into the player (its start_url; an older install may still open `/`). */
export function standalone(): boolean {
  return matchMedia("(display-mode: standalone)").matches || !!(navigator as { standalone?: boolean }).standalone;
}
