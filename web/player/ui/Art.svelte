<script lang="ts">
  import { api } from "../../core";
  let { id, size, radius = 6 }: { id: number | null; size?: number; radius?: number } = $props();
  let failed = $state<number | null>(null);
  let retry = $state<number | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const src = $derived(id === null ? "" : api.artUrl(id, size && size <= 48 ? 96 : 512, retry === id));
  function onerror() {
    if (retry === id) { failed = id; return; }
    const cur = id;
    clearTimeout(timer);
    timer = setTimeout(() => { if (id === cur) retry = cur; }, 1000);
  }
  $effect(() => { id; return () => clearTimeout(timer); });
</script>
<div class="art" style:width={size ? `${size}px` : null} style:height={size ? `${size}px` : null} style:border-radius="{radius}px">
  {#if id !== null && src && failed !== id}
    <img {src} alt="" decoding="async" draggable="false" {onerror} />
  {/if}
</div>
<style>
  .art { flex: none; overflow: hidden; background: var(--art-bg); }
  img { display: block; width: 100%; height: 100%; object-fit: cover; }
</style>
