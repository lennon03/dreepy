// Web version: installing the app. Chrome and Edge make an offer, once and early, so it is caught here and kept for the Install
// buttons (sidebar and Settings). Without an offer (Firefox, Safari, already installed) the buttons say how to do it by hand.

type InstallEvent = Event & { prompt(): Promise<unknown> };

let offer: InstallEvent | null = null;

export const install = $state({
  /** Show the Install buttons: in a browser tab and not just installed. */
  show: !matchMedia("(display-mode: standalone)").matches && !(navigator as { standalone?: boolean }).standalone,
  /** The toast that says how to install by hand. */
  help: null as string | null,
  /** A newer version runs behind this page: it needs a reload. */
  updated: false,
});

addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); offer = e as InstallEvent; install.help = null; });
addEventListener("appinstalled", () => { offer = null; install.show = false; install.help = null; });

function byHand(): string {
  const ua = navigator.userAgent;
  if (/iPhone|iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "To install Dreepy, tap Share, then Add to Home Screen.";
  if (/Android/.test(ua)) return "To install Dreepy, open the browser menu and choose Install app or Add to Home screen.";
  if (/Firefox/.test(ua)) return "Firefox may not be able to install Dreepy. Open this page in Chrome or Edge to install it.";
  if (/Safari/.test(ua) && !/Chrome/.test(ua)) return "To install Dreepy, choose File, then Add to Dock.";
  return "Your browser is not offering to install Dreepy now. It may be installed already: look for Open in app or Install in the address bar or the browser menu.";
}

/** Opens the browser's install dialog, or says how to install by hand. An offer can be used once. */
export async function installApp(): Promise<void> {
  const o = offer;
  offer = null;
  if (o) await o.prompt();
  else install.help = byHand();
}
