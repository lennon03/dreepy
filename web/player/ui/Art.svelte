<script lang="ts">
  import { api } from "../../core";
  let { id, size, radius = 6 }: { id: number | null; size?: number; radius?: number } = $props();
  const css = $derived(size ?? 256); // a grid tile has no size: its width is 192 to 384, 256 is the middle
  let failed = $state<number | null>(null);
  let retry = $state<number | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** A thumbnail that was made after the tile appeared (it fades in). */
  let late = $state<{ k: string; url: string } | null>(null);
  const k = $derived(`${id}@${css}`);
  const ready = $derived(id === null ? "" : api.artThumb(id, css, retry === id));
  const src = $derived(ready || (late?.k === k ? late.url : ""));
  // the small copy is made (a few at a time, the tiles on screen first) and the tile shows its colour until then
  $effect(() => {
    if (id === null || ready) return;
    const job = api.artThumbLoad(id, css);
    if (!job) return;
    const key = k;
    let gone = false;
    job.done.then((url) => { if (!gone && url) late = { k: key, url }; }, () => {});
    return () => { gone = true; job.cancel(); };
  });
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
    <img {src} alt="" decoding="async" draggable="false" class:fade={!ready} {onerror} />
  {/if}
</div>
<style>
  .art { flex: none; overflow: hidden; background: var(--art-bg); }
  img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .fade { animation: in 0.18s ease-out; }
  @keyframes in { from { opacity: 0; } }
  @media (prefers-reduced-motion: reduce) { .fade { animation: none; } }
</style>
