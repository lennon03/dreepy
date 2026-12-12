<script lang="ts" module>
  import type { IconName } from "./icons";
  export interface PaletteItem { key: string; title: string; right?: string; art?: number | null; icon?: IconName; pick: () => void; menu?: (e: MouseEvent) => void }
  export interface PaletteGroup { name?: string; items: PaletteItem[] }
</script>
<script lang="ts">
  // palette.rs + finder.rs: text box on top, grouped results below, arrows and Enter.
  import Icon from "./Icon.svelte";
  import Art from "./Art.svelte";
  let { placeholder, groups, query = $bindable(""), empty, onclose }: {
    placeholder: string; groups: PaletteGroup[]; query?: string; empty: string; onclose: () => void;
  } = $props();
  let sel = $state(0);
  let input: HTMLInputElement;
  let list = $state<HTMLDivElement>();
  const flat = $derived(groups.flatMap((g) => g.items));
  $effect(() => { input.focus(); });
  $effect(() => { query; sel = 0; });
  function pick(i: PaletteItem | undefined) { if (i) { onclose(); i.pick(); } }
  function key(e: KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (flat.length) sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + flat.length) % flat.length;
      queueMicrotask(() => list?.querySelector(".on")?.scrollIntoView({ block: "nearest" }));
    } else if (e.key === "Enter") pick(flat[sel]);
    else if (e.key === "Escape") { e.stopPropagation(); onclose(); }
  }
</script>
<div class="overlay" role="presentation" onpointerdown={(e) => { if (e.target === e.currentTarget) onclose(); }}>
  <div class="box">
    <input class="elev q" bind:this={input} bind:value={query} {placeholder} aria-label={placeholder} onkeydown={key} />
    <div class="elev res" bind:this={list}>
      {#each groups as g}
        {#if g.name && g.items.length}<div class="gh">{g.name}</div>{/if}
        {#each g.items as it (it.key)}
          <button class="it" class:on={flat[sel] === it} onclick={() => pick(it)} oncontextmenu={it.menu} tabindex="-1">
            {#if it.icon}<span class="ic"><Icon name={it.icon} /></span>{:else if it.art !== undefined}<span class="ic"><Art id={it.art} size={16} radius={2} /></span>{/if}
            <span class="ellipsis t">{it.title}</span>
            {#if it.right}<span class="ellipsis r">{it.right}</span>{/if}
          </button>
        {/each}
      {/each}
      {#if !flat.length}<div class="none">{empty}</div>{/if}
    </div>
  </div>
</div>
<style>
  .overlay { position: fixed; inset: 0; z-index: 60; display: flex; background: #0000007a; }
  .box { margin: auto; width: min(550px, calc(100vw - 24px)); height: min(500px, calc(100vh - 24px)); display: flex; flex-direction: column; gap: 8px; }
  .q { flex: none; height: 44px; padding: 12px 14px; font-size: 14px; line-height: 18px; font-weight: 600; border-radius: 8px; }
  .q:focus-visible { outline: none; }
  .q::placeholder { color: var(--text-off); }
  .res { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: thin; scrollbar-color: #686871 transparent; border-radius: 8px; padding: 6px; display: flex; flex-direction: column; gap: 2px; }
  .gh { flex: none; padding: 4px 10px; font-size: 12px; font-weight: 700; color: var(--text2); }
  .it { flex: none; display: flex; align-items: center; padding: 6px 10px; font-size: 14px; border-radius: 4px; border: 1px solid transparent; }
  .it:hover, .it.on { background: var(--palette-hover); }
  .it:active { background: #212122; }
  .ic { margin-right: 8px; }
  .t { font-weight: 700; flex: 0 1 auto; }
  .r { margin-left: auto; padding-left: 12px; color: var(--text2); }
  .none { margin: auto; font-size: 14px; color: var(--text2); }
</style>
