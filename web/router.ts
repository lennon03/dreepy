// The web version's few pages, by path (History API; vercel.json sends every path to index.html):
// `/` the hub, `/start` "An equalizer that follows your volume", `/player` the player, `/settings` and `/settings/<section>` the sound settings, `/docs` and `/docs/<page>` the guide.
// Pure, so it can be tested.
export type Route = { view: "hub" } | { view: "start" } | { view: "player" } | { view: "settings"; section: string | null } | { view: "docs"; page: string };

/** The guide's index is the page "index". */
export const DOCS_INDEX = "index";

export function parseRoute(path: string): Route {
  const p = path.split(/[?#]/)[0]!.split("/").filter(Boolean);
  if (p[0] === "start") return { view: "start" };
  if (p[0] === "player") return { view: "player" };
  if (p[0] === "settings") return { view: "settings", section: p[1] ? decodeURIComponent(p[1]) : null };
  if (p[0] === "docs") return { view: "docs", page: p[1] && p[1] !== DOCS_INDEX ? decodeURIComponent(p[1]) : DOCS_INDEX };
  return { view: "hub" };
}

export const docsPath = (page: string): string => (page === DOCS_INDEX ? "/docs" : `/docs/${encodeURIComponent(page)}`);
export const PLAYER = "/player";
export const settingsPath = (section: string | null): string => (section ? `/settings/${encodeURIComponent(section)}` : "/settings");
/** Pages that always load whole: their start-up (the store, the helper link) must not meet a page that started without it. */
export const fullLoad = (path: string): boolean => { const v = parseRoute(path).view; return v === "player" || v === "settings" || v === "start"; };

const REPO = "https://github.com/lennon03/dreepy/blob/main/";
/** A link inside a guide page (docs/guide/*.md) as the app shows it: pages of the guide stay in the app, other repository files go to GitHub. */
export function docLink(href: string): { href: string; external?: boolean } {
  if (/^(https?:|mailto:)/i.test(href) || href.startsWith("#")) return { href, external: !href.startsWith("#") && !href.startsWith("mailto:") };
  const [file = "", hash = ""] = href.split("#");
  const h = hash ? "#" + hash : "";
  if (file.startsWith("../")) return { href: REPO + file.replace(/^(\.\.\/)+/, "") + h, external: true };
  const m = file.match(/^(?:\.\/)?([\w-]+)\.md$/);
  if (m) return { href: (m[1] === "README" ? "/docs" : docsPath(m[1]!)) + h };
  return { href, external: true };
}
/** An image of a guide page: the screenshots folder is served at /docs-img/. */
export const docImage = (src: string): string => src.replace(/^(\.\.\/)?screenshots\//, "/docs-img/");
