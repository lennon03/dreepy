<script lang="ts">
  // Dev A/B picker: Ctrl+Shift+V (or the button in Settings, About) shows every registered switch; a pick updates the page at once.
  import "./registry";
  import Icon from "../player/ui/Icon.svelte";
  import Seg from "../player/ui/Seg.svelte";
  import { variants } from "./variants.svelte";

  let panel = $state<HTMLElement>();
  let copied = $state(false);
  const summary = $derived(variants.summary());

  const typing = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]");
  function onkey(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.code === "KeyV" || e.key.toLowerCase() === "v") && !e.repeat && (variants.open || !typing(e.target))) {
      e.preventDefault();
      variants.open = !variants.open;
    }
  }
  // Keys stay in the panel, so Space picks a button instead of play / pause. Shortcuts with Ctrl still go through.
  function panelkey(e: KeyboardEvent) {
    if (e.key === "Escape") { e.preventDefault(); variants.open = false; }
    if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
  }
  $effect(() => { if (variants.open) panel?.focus(); });

  async function copy() {
    try { await navigator.clipboard.writeText(summary); copied = true; setTimeout(() => (copied = false), 1500); } catch {}
  }
</script>
<svelte:window onkeydown={onkey} />
{#if variants.open}
  <div class="vp elev" role="dialog" aria-label="A/B variants" tabindex="-1" bind:this={panel} onkeydown={panelkey}>
    <header>
      <b>A/B variants</b>
      <span class="dim">Ctrl+Shift+V</span>
      <button class="nav-btn" onclick={() => (variants.open = false)} aria-label="Close"><Icon name="x" size={14} /></button>
    </header>
    <div class="list">
      {#each variants.list as v (v.id)}
        {@const pick = variants.get(v.id)}
        {@const note = v.options.find((o) => o.id === pick)?.note}
        <section>
          <div class="title" title={v.title}><b>{v.id}</b> {v.title}</div>
          <Seg label={`${v.id} ${v.title}`} value={pick} options={v.options} onpick={(o) => variants.set(v.id, o)} />
          {#if note || pick !== v.def}<p class="dim">{note ?? ""}{#if pick !== v.def}{note ? " · " : ""}Recommended: {v.def}{/if}</p>{/if}
        </section>
      {:else}
        <p class="dim empty">No switches yet. Add them in web/dev/registry.ts.</p>
      {/each}
    </div>
    {#if variants.list.length}
      <footer>
        <input class="input" readonly value={summary} aria-label="Current choices" onfocus={(e) => e.currentTarget.select()} />
        <button class="btn sm" onclick={copy}>{copied ? "Copied" : "Copy"}</button>
        <button class="btn sm" onclick={() => variants.reset()}>Reset all to recommended</button>
      </footer>
    {/if}
  </div>
{/if}
<style>
  .vp { position: fixed; left: 12px; bottom: 78px; z-index: 80; width: 440px; max-width: calc(100vw - 24px); max-height: calc(100vh - 100px); display: flex; flex-direction: column; font-size: 13px; outline: none; }
  header { display: flex; align-items: center; gap: 8px; padding: 6px 6px 6px 12px; border-bottom: 1px solid var(--elev-border); }
  header .dim { margin-left: auto; font-size: 12px; }
  .list { overflow-y: auto; padding: 8px 12px; display: flex; flex-direction: column; gap: 12px; }
  section { display: flex; flex-direction: column; gap: 4px; }
  .title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dim { color: var(--text2); font-size: 12px; margin: 0; }
  .empty { padding: 4px 0; }
  footer { display: flex; flex-wrap: wrap; gap: 6px; padding: 8px 12px; border-top: 1px solid var(--elev-border); }
  footer .input { flex: 1; min-width: 0; font-size: 12px; }
</style>
