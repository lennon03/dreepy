<script lang="ts">
  // Bottom of the player's sidebar: where Dreepy works (shared/mode.ts) and a menu to change it. A place that lacks something says so and
  // opens Where it works, which has the steps.
  import { tick } from "svelte";
  import { placeInfo, type Place } from "../../shared/mode";
  import { currentMode, currentPlace } from "../core/mode.svelte";
  import { PLACE_ICON, lacks, needsSetup, openPlaces, places, setPlace } from "../core/places.svelte";
  import { watchExtension, ext } from "../core/ext.svelte";
  import WebVolume from "../eq/WebVolume.svelte";
  import { pop } from "../motion";
  import Icon from "./ui/Icon.svelte";
  import { tip } from "./ui/tip.svelte";

  let { collapsed = false }: { collapsed?: boolean } = $props();

  const cur = $derived(currentPlace());
  const title = $derived(placeInfo(cur).title);
  const warn = $derived(needsSetup());
  let open = $state(false);
  let btn = $state<HTMLButtonElement>();
  let menuEl = $state<HTMLDivElement>();
  let at = $state({ left: 0, top: 0 });
  let mw = $state(0), mh = $state(0);

  async function show() {
    const r = btn!.getBoundingClientRect();
    at = { left: r.left, top: r.top };
    open = true;
    await tick();
    menuEl?.querySelector<HTMLElement>("[aria-checked=true]")?.focus();
  }
  function close(focus = true) { open = false; if (focus) btn?.focus(); }
  // while the menu is open the extension is asked every 2 s
  $effect(() => { if (open) return watchExtension(); });

  function keys(e: KeyboardEvent) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return close(); }
    if (e.key === "Tab") return close(false);
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key) || (e.target as HTMLElement).closest(".vol")) return;
    e.preventDefault();
    const all = [...menuEl!.querySelectorAll<HTMLElement>("[data-nav]")];
    const i = all.indexOf(document.activeElement as HTMLElement);
    const n = e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length;
    all[n]?.focus();
  }
  async function choose(p: Place) {
    const ok = lacks(p) === null;
    close(ok);
    if (p !== cur) await setPlace(p);
    if (!ok) openPlaces();
  }
</script>

<button bind:this={btn} class="mode" class:collapsed aria-haspopup="menu" aria-expanded={open} aria-label={collapsed ? `Works in: ${title}${warn ? ", needs a setup" : ""}` : null}
  onclick={() => (open ? close() : void show())} use:tip={collapsed ? `Works in: ${title}${warn ? " (needs a setup)" : ""}` : (warn ? "Something it needs is missing" : "")}>
  <span class="ic"><Icon name={PLACE_ICON[cur]} size={18} />{#if warn}<i class="dot" aria-hidden="true"></i>{/if}</span>
  {#if !collapsed}<span class="ellipsis nm">{title}</span><Icon name="chevron-up" size={14} />{/if}
</button>
{#if open}
  <div class="veil" role="presentation" onpointerdown={() => close(false)}></div>
  <div class="elev menu" role="menu" tabindex="-1" aria-label="Where Dreepy works" bind:this={menuEl} onkeydown={keys} use:pop bind:offsetWidth={mw} bind:offsetHeight={mh}
    style:left="{Math.max(4, Math.min(at.left, innerWidth - mw - 4))}px" style:top="{Math.max(4, at.top - mh - 6)}px" style:max-height="{innerHeight - 8}px">
    <div class="cap">Where Dreepy works</div>
    {#each places as p (p.id)}
      {@const ok = lacks(p.id) === null}
      <button class="item" role="menuitemradio" aria-checked={p.id === cur} data-nav onclick={() => choose(p.id)}>
        <span class="mi">{#if p.id === cur}<Icon name="check" size={18} />{/if}</span>
        <span class="tx"><span class="t">{p.title}</span><small>{p.line}</small></span>
        {#if !ok}<span class="su">Set up</span>{/if}
      </button>
    {/each}
    <button class="item more" role="menuitem" data-nav onclick={() => { close(false); openPlaces(); }}><span class="mi"><Icon name="settings" size={18} /></span><span class="tx"><span class="t">Where it works</span></span></button>
    {#if currentMode() === "web" && ext.status}
      <div class="vol"><span class="vl">Tab volume</span><WebVolume compact /></div>
    {/if}
  </div>
{/if}

<style>
  .mode { flex: none; display: flex; align-items: center; gap: 6px; width: 100%; padding: 7px 9px; border: 1px solid transparent; border-radius: 4px; font-size: 14px; line-height: 18px; font-weight: 600; text-align: left; }
  .mode:hover { background: var(--nav-hover); }
  .mode:active { background: var(--nav-active); }
  .mode[aria-expanded="true"] { background: var(--nav-on); }
  .mode:focus-visible { outline-offset: -2px; }
  .mode.collapsed { width: 36px; height: 34px; padding: 0; justify-content: center; }
  .nm { flex: 1; min-width: 0; }
  .ic { position: relative; display: flex; }
  .dot { position: absolute; top: -2px; right: -3px; width: 8px; height: 8px; border-radius: 50%; background: var(--error); border: 1px solid var(--bg1, #121213); }
  .veil { position: fixed; inset: 0; z-index: 70; }
  .menu { position: fixed; z-index: 71; width: 320px; max-width: calc(100vw - 8px); overflow-y: auto; padding: 2px; display: flex; flex-direction: column; gap: 1px; box-shadow: var(--shadow-sm); }
  .menu:focus { outline: none; }
  .cap { padding: 6px 8px 4px; font-size: 12px; line-height: 16px; color: var(--text2); }
  .su { flex: none; align-self: center; margin-left: 8px; font-size: 12px; color: var(--link); }
  .more { margin-top: 2px; border-top-color: var(--elev-border); border-radius: 0 0 4px 4px; }
  .item { flex: none; width: 100%; display: flex; align-items: flex-start; padding: 6px 5px; border: 1px solid transparent; border-radius: 4px; text-align: left; font-size: 14px; line-height: 18px; }
  .item:hover, .item:focus-visible { background: var(--nav-hover); }
  .mi { width: 18px; height: 18px; margin: 0 7px 0 0; flex: none; color: var(--text2); }
  .tx { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .t { font-weight: 600; }
  small { font-size: 12px; line-height: 16px; font-weight: 400; color: var(--text2); }
  .vol { padding: 8px 8px 6px; border-top: 1px solid var(--elev-border); margin-top: 2px; }
  .vl { display: block; margin-bottom: 8px; font-size: 12px; font-weight: 600; color: var(--text2); }
</style>
