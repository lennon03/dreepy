declare module "*.svelte" {
  import type { Component } from "svelte";
  const component: Component<any>;
  export default component;
}
// Has no types of its own.
declare module "audio-type" {
  export default function getType(bytes: Uint8Array): string | undefined;
}
// Set to true by the web (PWA) build (`define`); absent in the desktop build. Read it only through web/core/platform.ts.
declare const __DREEPY_WEB__: boolean | undefined;
