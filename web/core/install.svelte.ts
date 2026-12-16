// Web version: the browser's offer to install the app (Chrome and Edge). It is made once, early, so it is caught here and kept for
// the button in Settings. Never made when the app is already installed, or by browsers that cannot install.
import { isWeb } from "./platform";

type InstallEvent = Event & { prompt(): Promise<unknown> };

export const install = $state({ offer: null as InstallEvent | null });

if (isWeb) {
  addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); install.offer = e as InstallEvent; });
  addEventListener("appinstalled", () => { install.offer = null; });
}

/** Opens the browser's install dialog. An offer can be used once. */
export async function installApp(): Promise<void> {
  const offer = install.offer;
  install.offer = null;
  await offer?.prompt();
}
