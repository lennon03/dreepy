// The link between the web version (PWA) and the Chrome extension (extension/README.md): the PWA pushes the user's settings.

/**
 * Id of the extension (32 letters). Pinned by the `key` in extension/manifest.json, so every unpacked load gets it; the Chrome Web Store
 * assigns its own id: then replace it here (the PWA's push and the helper's allowed origin both follow). See extension/README.md.
 */
export const EXTENSION_ID = "depnoddbcanhpfncccgaineijccpedlg";

/** Sent by the PWA with chrome.runtime.sendMessage(EXTENSION_ID, ...) (externally_connectable), whenever the settings change. */
export interface PushSettings { type: "settings"; settings: unknown }
