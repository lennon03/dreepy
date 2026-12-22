// Dreepy's own pages: they already apply the effects, so their tab is never captured (it would be heard with everything twice).

export const OWN_PAGE = "Dreepy already has its own sound. Use this on other tabs.";

/** The pages of the manifest's externally_connectable (the website, and localhost for development). Its patterns name no port: any port counts. */
export function isOwnPage(url: string | undefined): boolean {
  if (!url || !URL.canParse(url)) return false;
  const u = new URL(url);
  return (chrome.runtime.getManifest().externally_connectable?.matches ?? []).some((m) => {
    const own = new URL(m.replace(/\*$/, ""));
    return u.protocol === own.protocol && u.hostname === own.hostname;
  });
}
