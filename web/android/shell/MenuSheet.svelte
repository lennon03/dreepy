<script lang="ts">
  // The app's context menus (nav.menu, made by the shared player/actions.ts) as a sheet from the bottom. It can be dragged away.
  import { nav, type MenuItem } from "../../player/nav.svelte";
  import Icon from "../../player/ui/Icon.svelte";
  import { fade, reduced, rise, swipeY } from "../../motion";
  let armed = $state<MenuItem | null>(null);
  $effect(() => { nav.menu; armed = null; });
  function run(i: MenuItem) {
    if (i.confirm && armed !== i) { armed = i; return; }
    nav.menu = null;
    i.run();
  }
  let panel = $state<HTMLDivElement>();
  // a list longer than the sheet scrolls; a shorter one leaves the finger to the drag
  const fit = (n: HTMLElement) => { n.style.touchAction = n.scrollHeight > n.clientHeight ? "pan-y" : "none"; };
  const drag = (y: number, ease = false) => {
    if (!panel) return;
    panel.style.transition = ease && !reduced() ? "transform .2s ease-out" : "";
    panel.style.setProperty("--drag", `${y}px`);
    panel.style.transform = `translateY(${y}px)`;
  };
  const swipe = {
    start: (down: boolean) => down && (panel?.querySelector(".items")?.scrollTop ?? 0) <= 0,
    move: (dy: number) => drag(Math.max(0, dy)),
    end: (dy: number, vy: number) => { if (dy > 80 || vy > 600) nav.menu = null; else drag(0, true); },
  };
</script>
{#if nav.menu}
  {@const m = nav.menu}
  <button class="shade" aria-label="Close menu" onclick={() => (nav.menu = null)} transition:fade></button>
  <div class="sheet elev" role="menu" bind:this={panel} transition:rise use:swipeY={swipe}>
    <span class="grip"></span>
    <div class="items" use:fit>
      {#each m.items as i}
        {#if i === "sep"}<div class="sep"></div>
        {:else}
          <button role="menuitem" class="press" class:danger={armed === i} onclick={() => run(i)}>
            <span class="mi">{#if i.checked}<Icon name="check" size={20} />{:else if i.icon}<Icon name={i.icon} size={20} />{/if}</span>
            {#if i.curve}<svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true"><path d={i.curve} fill="none" stroke="currentColor" stroke-width="1.5" /></svg>{/if}
            <span class="ellipsis">{armed === i ? i.confirm : i.label}</span>
          </button>
        {/if}
      {/each}
    </div>
  </div>
{/if}
<style>
  .shade { position: fixed; inset: 0; z-index: 70; background: #000000a0; }
  .sheet { position: fixed; left: 0; right: 0; bottom: 0; z-index: 71; max-height: 80%; display: flex; flex-direction: column; padding: 0 8px 8px; border-width: 1px 0 0; border-radius: 16px 16px 0 0; touch-action: none; }
  .grip { flex: none; align-self: center; width: 36px; height: 4px; margin: 8px 0 6px; border-radius: 2px; background: var(--control-border-hover); }
  .items { min-height: 0; overflow-y: auto; }
  .items button { display: flex; align-items: center; gap: 14px; width: 100%; min-height: 48px; padding: 0 12px; border-radius: 8px; font-size: 15px; }
  .items button:active { background: var(--nav-hover); }
  .mi { flex: none; width: 20px; height: 20px; color: var(--text2); }
  .danger, .danger .mi { color: var(--error); }
  .sep { height: 1px; margin: 4px 0; background: var(--elev-border); }
</style>
