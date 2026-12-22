import { mount } from "svelte";
import Root from "./Root.svelte";
import { install } from "./core/install.svelte"; // listens from the start for the browser's offer to install

mount(Root, { target: document.getElementById("app")! });

// The web version installs as an app and opens offline (build-pwa.ts writes sw.js).
// A new version replaces the files under an open page, whose workers then do not fit it: ask for a reload.
if (navigator.serviceWorker?.controller) navigator.serviceWorker.addEventListener("controllerchange", () => (install.updated = true));
if ("serviceWorker" in navigator) addEventListener("load", () => void navigator.serviceWorker.register("/sw.js").catch(() => {}));
