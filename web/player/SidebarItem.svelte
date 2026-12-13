<script lang="ts">
  import Icon from "./ui/Icon.svelte";
  import type { IconName } from "./ui/icons";
  let { icon, label, sub, active = false, collapsed = false, search = false, onclick, oncontextmenu }: {
    icon: IconName; label: string; sub?: string; active?: boolean; collapsed?: boolean; search?: boolean;
    onclick: (e: MouseEvent) => void; oncontextmenu?: (e: MouseEvent) => void;
  } = $props();
  let fly = $state<{ x: number; y: number } | null>(null);
  const enter = (e: PointerEvent) => { if (collapsed) { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); fly = { x: r.right + 4, y: r.top }; } };
</script>
<button class="item" class:active class:collapsed class:search aria-label={collapsed ? label : null} aria-current={active ? "page" : null}
  {onclick} {oncontextmenu} onpointerenter={enter} onpointerleave={() => (fly = null)}>
  <Icon name={icon} size={18} />
  {#if !collapsed}<span class="txt"><span class="ellipsis">{label}</span>{#if sub}<small>{sub}</small>{/if}</span>{/if}
</button>
{#if collapsed && fly}<div class="elev fly" style:left="{fly.x}px" style:top="{fly.y}px">{label}</div>{/if}
<style>
  .item { display: flex; flex: none; gap: 6px; width: 100%; padding: 7px 9px; border: 1px solid transparent; border-radius: 4px; font-size: 14px; line-height: 18px; font-weight: 600; }
  .item:focus-visible { outline-offset: -2px; } /* full-width row: an outside ring would be cut by the list */
  .item.active { background: var(--nav-on); }
  .item:hover { background: var(--nav-hover); }
  .item:active { background: var(--nav-active); }
  .collapsed { width: 36px; height: 34px; padding: 0; align-items: center; justify-content: center; }
  .txt { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  small { margin-top: 2px; font-size: 12px; font-weight: 400; color: var(--text2); }
  .fly { position: fixed; z-index: 50; padding: 5px 12px 6px; font-size: 14px; border-radius: 4px; white-space: nowrap; pointer-events: none; box-shadow: var(--shadow-sm); }
</style>
