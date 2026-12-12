<script lang="ts">
  let { id, size, radius = 6 }: { id: number | null; size?: number; radius?: number } = $props();
  let failed = $state<number | null>(null);
</script>
<div class="art" style:width={size ? `${size}px` : null} style:height={size ? `${size}px` : null} style:border-radius="{radius}px">
  {#if id !== null && failed !== id}
    <img src={`/api/tracks/${id}/art`} alt="" loading="lazy" decoding="async" draggable="false" onerror={() => (failed = id)} />
  {/if}
</div>
<style>
  .art { flex: none; overflow: hidden; background: var(--art-bg); }
  img { display: block; width: 100%; height: 100%; object-fit: cover; }
</style>
