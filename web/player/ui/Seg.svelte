<script lang="ts" generics="T extends string">
  // segmented_control.rs
  let { value, options, onpick, label }: { value: T; options: { id: T; label: string; color?: string }[]; onpick: (v: T) => void; label: string } = $props();
</script>
<div class="seg" role="group" aria-label={label}>
  {#each options as o (o.id)}
    <button class:on={value === o.id} aria-pressed={value === o.id} onclick={() => onpick(o.id)}>
      {#if o.color}<i style:background={o.color}></i>{/if}{o.label}
    </button>
  {/each}
</div>
<style>
  .seg { display: flex; gap: 2px; padding: 2px; border: 1px solid var(--control-border); border-radius: 6px; background: var(--bg2); }
  button { flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px; padding: 3px 8px 2px; font-size: 12px; border-radius: 4px; color: var(--text2); white-space: nowrap; }
  button:hover { background: var(--nav-hover); }
  button.on { background: var(--primary); color: var(--primary-text); }
  i { width: 8px; height: 8px; border-radius: 50%; }
</style>
