// The link between the web version (PWA) and the Chrome extension (extension/README.md): the PWA pushes the user's settings.

/**
 * Id of the extension, as chrome://extensions shows it (32 letters). Empty = no push: set it after loading the extension unpacked,
 * later to the Chrome Web Store id. See extension/README.md.
 */
export const EXTENSION_ID = "";

/** Sent by the PWA with chrome.runtime.sendMessage(EXTENSION_ID, ...) (externally_connectable), whenever the settings change. */
export interface PushSettings { type: "settings"; settings: unknown }
