<script lang="ts">
  import Icon from "./Icon.svelte";
  let { id, size = 40, radius = 6 }: { id: number | null; size?: number | string; radius?: number | string } = $props();
  let failed = $state(false);
  $effect(() => { id; failed = false; });
  const px = (v: number | string) => (typeof v === "number" ? `${v}px` : v);
</script>
<div class="art" style="width:{px(size)};height:{px(size)};border-radius:{px(radius)}">
  {#if id !== null && !failed}
    <img src={`/api/tracks/${id}/art`} alt="" loading="lazy" decoding="async" onerror={() => (failed = true)} />
  {:else}
    <Icon name="note" size={18} />
  {/if}
</div>
<style>
  .art { background: var(--art-bg); display: grid; place-items: center; overflow: hidden; flex: none; color: var(--text-disabled); }
  img { width: 100%; height: 100%; object-fit: cover; display: block; }
</style>
