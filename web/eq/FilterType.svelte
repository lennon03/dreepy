<script lang="ts">
  // The box on top of a filter's column: type menu, and a click anywhere else in it turns the filter off or on.
  // Remove (A6, see the A/B picker): A = its own button at the foot of the column (RemoveBand), B = last item of the type menu,
  // C = in this box, at the right end, with the type menu moved to the left.
  import type { Filter } from "../../shared/types";
  import { variant } from "../dev/variants.svelte";
  import { nav, type Menu } from "../player/nav.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import { KIND_ICON, KINDS } from "./util";

  let { f, label, ontype, onremove, ontoggle }: {
    f: Filter; label: string; ontype: (kind: string) => void; onremove: () => void; ontoggle: () => void;
  } = $props();
  const cur = $derived(KINDS.find(([k]) => k === (f.type ?? "pk")) ?? KINDS[0]);
  const on = $derived(f.enabled !== false);
  function menu(e: MouseEvent) {
    const items: Menu = KINDS.map(([kind, name]) => ({ label: name, curve: KIND_ICON[kind], checked: kind === cur[0], run: () => ontype(kind) }));
    if (variant("A6") === "B") items.push("sep", { label: `Remove ${label.toLowerCase()}`, icon: "trash", run: onremove });
    nav.openMenuAt(e, items);
  }
</script>

<div class="ft" class:off={!on} class:end={variant("A6") === "C"} role="group" aria-label={`${label} type`}>
  <button class="tg" role="switch" aria-checked={on} aria-label={`${label} on`} title={on ? "Click to turn off" : "Click to turn on"} onclick={ontoggle}></button>
  <button class="kind" aria-haspopup="menu" aria-label={`${label} type: ${cur[1]}`} title={cur[1]} onclick={menu}>
    <svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true"><path d={KIND_ICON[cur[0]]} fill="none" stroke="currentColor" stroke-width="1.5" /></svg>
    <Icon name="chevron-down" size={10} />
  </button>
  {#if variant("A6") === "C"}<button class="x" aria-label={`Remove ${label.toLowerCase()}`} title="Remove" onclick={onremove}><Icon name="x" size={14} /></button>{/if}
</div>

<style>
  /* the type sits in the middle; the free space on both sides is the on / off button behind */
  .ft { position: relative; display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; height: 32px; padding: 0 3px; border: 1px solid var(--control-border); border-radius: 8px; color: var(--text); }
  .ft:hover { background: color-mix(in srgb, var(--nav-hover) 55%, transparent); }
  .tg { position: absolute; inset: 0; border-radius: 7px; }
  .kind, .x { position: relative; display: flex; align-items: center; justify-content: center; height: 26px; border-radius: 6px; color: inherit; }
  .kind { grid-column: 2; gap: 2px; padding: 0 3px; }
  .kind:hover, .x:hover { background: var(--nav-hover); color: var(--text); }
  /* C: type on the left, remove on the right, the on / off space between them */
  .ft.end { grid-template-columns: auto 1fr auto; }
  .ft.end .kind { grid-column: 1; }
  .x { grid-column: 3; width: 24px; color: var(--text2); }
  /* off: grey all through, still editable */
  .ft.off { color: var(--text-off); border-color: color-mix(in srgb, var(--text-off) 45%, transparent); }
  .ft.off .x { color: var(--text-off); }
  .ft.off .kind:hover, .ft.off .x:hover { color: var(--text2); }
</style>
