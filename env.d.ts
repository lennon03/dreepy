declare module "*.svelte" {
  import type { Component } from "svelte";
  const component: Component<any>;
  export default component;
}
// Has no types of its own.
declare module "audio-type" {
  export default function getType(bytes: Uint8Array): string | undefined;
}
