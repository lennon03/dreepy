<script lang="ts">
  // A sheet from the bottom over a shade: menus, the name box, the confirm dialog, the playlist picker. It can be dragged away.
  import type { Snippet } from "svelte";
  import { fade, reduced, rise, swipeY } from "../../motion";
  let { label, role = "dialog", onclose, children }: { label: string; role?: string; onclose: () => void; children: Snippet } = $props();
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
    end: (dy: number, vy: number) => { if (dy > 80 || vy > 600) onclose(); else drag(0, true); },
  };
</script>
<button class="shade" aria-label="Close" onclick={onclose} transition:fade|global></button>
<div class="sheet elev" {role} aria-label={label} bind:this={panel} transition:rise|global use:swipeY={swipe}>
  <span class="grip"></span>
  <div class="items" use:fit>{@render children()}</div>
</div>
<style>
  .shade { position: fixed; inset: 0; z-index: 70; background: #000000a0; }
  .sheet { position: fixed; left: 0; right: 0; bottom: 0; z-index: 71; max-height: 80%; display: flex; flex-direction: column; padding: 0 8px 8px; border-width: 1px 0 0; border-radius: 16px 16px 0 0; touch-action: none; }
  .grip { flex: none; align-self: center; width: 36px; height: 4px; margin: 8px 0 6px; border-radius: 2px; background: var(--control-border-hover); }
  .items { min-height: 0; overflow-y: auto; }
  /* the rows of a menu */
  .items :global(.pick) { display: flex; align-items: center; gap: 14px; width: 100%; min-height: 48px; padding: 0 12px; border-radius: 8px; font-size: 15px; }
  .items :global(.pick:active) { background: var(--nav-hover); }
  .items :global(.mi) { flex: none; width: 20px; height: 20px; color: var(--text2); }
</style>
