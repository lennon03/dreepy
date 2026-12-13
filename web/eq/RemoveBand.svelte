<script lang="ts">
  // A6 option A: remove, at the foot of a filter's column, far from its type menu. Delete with that option's losers.
  import Icon from "../player/ui/Icon.svelte";
  let { label, onremove }: { label: string; onremove: () => void } = $props();
</script>

<button class="rm" aria-label={`Remove ${label.toLowerCase()}`} title="Remove" onclick={onremove}><Icon name="trash" size={14} /></button>

<style>
  .rm { display: flex; align-items: center; justify-content: center; width: 100%; height: 28px; border-radius: 8px; color: var(--text2); }
  .rm:hover { background: var(--nav-hover); color: var(--text); }
</style>
