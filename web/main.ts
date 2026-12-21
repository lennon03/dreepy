import { mount } from "svelte";
import Root from "./Root.svelte";
import "./core/install.svelte"; // listens from the start for the browser's offer to install

mount(Root, { target: document.getElementById("app")! });

// The web version installs as an app and opens offline (build-pwa.ts writes sw.js).
if ("serviceWorker" in navigator) addEventListener("load", () => void navigator.serviceWorker.register("/sw.js").catch(() => {}));
