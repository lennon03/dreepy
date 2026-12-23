declare module "*.svelte" {
  import type { Component } from "svelte";
  const component: Component<any>;
  export default component;
}

/** Set in the built PWA (build-pwa.ts). */
declare const DREEPY_BUILT: true | undefined;
