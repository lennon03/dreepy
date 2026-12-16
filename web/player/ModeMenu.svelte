<script lang="ts">
  // Web only, bottom of the sidebar: the current mode (shared/mode.ts) and a menu to change it. A mode that cannot be used now is greyed
  // (aria-disabled, so it stays focusable and says what is missing) and offers "Set up", which opens Settings, Mode at that thing.
  import { tick } from "svelte";
  import { MODES, type Mode } from "../../shared/mode";
  import { currentMode } from "../core/mode.svelte";
  import { MODE_ICON, availability, needsSetup, openSetup, pickMode } from "../core/modes.svelte";
  import { watchExtension, ext } from "../core/ext.svelte";
  import WebVolume from "../eq/WebVolume.svelte";
  import { pop } from "../motion";
  import Icon from "./ui/Icon.svelte";
  import { tip } from "./ui/tip.svelte";

  // look "item": in the settings nav, like its entries (32 px tall, 8 px radius, muted until hovered)
  let { collapsed = false, look = "side" }: { collapsed?: boolean; look?: "side" | "item" } = $props();

  const cur = $derived(currentMode());
  const title = $derived(MODES.find((m) => m.id === cur)!.title);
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
  async function choose(m: Mode) {
    const ok = availability(m).ok;
    close(ok);
    await pickMode(m);
  }
  function setup(m: Mode) { const a = availability(m); close(false); openSetup(a.missing); }
</script>

<button bind:this={btn} class="mode" class:collapsed class:navlook={look === "item"} aria-haspopup="menu" aria-expanded={open} aria-label={collapsed ? `Mode: ${title}${warn ? ", needs setup" : ""}` : null}
  onclick={() => (open ? close() : void show())} use:tip={collapsed ? `Mode: ${title}${warn ? " (needs setup)" : ""}` : (warn ? "Something this mode needs is missing" : "")}>
  <span class="ic"><Icon name={MODE_ICON[cur]} size={look === "item" ? 16 : 18} />{#if warn}<i class="dot" aria-hidden="true"></i>{/if}</span>
  {#if !collapsed}<span class="ellipsis nm">{title}</span><Icon name="chevron-up" size={14} />{/if}
</button>
{#if open}
  <div class="veil" role="presentation" onpointerdown={() => close(false)}></div>
  <div class="elev menu" role="menu" tabindex="-1" aria-label="Mode" bind:this={menuEl} onkeydown={keys} use:pop bind:offsetWidth={mw} bind:offsetHeight={mh}
    style:left="{Math.max(4, Math.min(at.left, innerWidth - mw - 4))}px" style:top="{Math.max(4, at.top - mh - 6)}px" style:max-height="{innerHeight - 8}px">
    {#each MODES as m (m.id)}
      {@const a = availability(m.id)}
      <div class="row">
        <button class="item" role="menuitemradio" aria-checked={m.id === cur} aria-disabled={!a.ok} data-nav class:off={!a.ok} onclick={() => choose(m.id)}>
          <span class="mi">{#if m.id === cur}<Icon name="check" size={18} />{/if}</span>
          <span class="tx"><span class="t">{m.title}</span><small>{a.ok ? m.line : a.note}</small></span>
        </button>
        {#if !a.ok}<button class="btn sm" data-nav onclick={() => setup(m.id)}>Set up</button>{/if}
      </div>
    {/each}
    {#if cur === "web" && ext.status}
      <div class="vol"><span class="vl">Web volume</span><WebVolume compact /></div>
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
  .mode.navlook { gap: 8px; height: 32px; padding: 6px 10px; border-radius: 8px; font-weight: 500; line-height: 20px; color: var(--text2); }
  .mode.navlook .ic { color: var(--text-off); }
  .mode.navlook:hover, .mode.navlook[aria-expanded="true"] { background: var(--nav-hover); color: var(--text); }
  .mode.navlook:is(:hover, [aria-expanded="true"]) .ic { color: var(--text); }
  .mode.navlook.collapsed { width: 40px; padding: 0; }
  .nm { flex: 1; min-width: 0; }
  .ic { position: relative; display: flex; }
  .dot { position: absolute; top: -2px; right: -3px; width: 8px; height: 8px; border-radius: 50%; background: var(--error); border: 1px solid var(--bg1, #121213); }
  .veil { position: fixed; inset: 0; z-index: 70; }
  .menu { position: fixed; z-index: 71; width: 320px; max-width: calc(100vw - 8px); overflow-y: auto; padding: 2px; display: flex; flex-direction: column; gap: 1px; box-shadow: var(--shadow-sm); }
  .menu:focus { outline: none; }
  .row { display: flex; align-items: center; gap: 6px; padding-right: 4px; }
  .item { flex: 1; min-width: 0; display: flex; align-items: flex-start; padding: 6px 5px; border: 1px solid transparent; border-radius: 4px; text-align: left; font-size: 14px; line-height: 18px; }
  .item:hover, .item:focus-visible { background: var(--nav-hover); }
  .item.off { opacity: .6; }
  .mi { width: 18px; height: 18px; margin: 0 7px 0 0; flex: none; color: var(--text2); }
  .tx { min-width: 0; display: flex; flex-direction: column; }
  .t { font-weight: 600; }
  small { font-size: 12px; line-height: 16px; font-weight: 400; color: var(--text2); }
  .vol { padding: 8px 8px 6px; border-top: 1px solid var(--elev-border); margin-top: 2px; }
  .vl { display: block; margin-bottom: 8px; font-size: 12px; font-weight: 600; color: var(--text2); }
</style>
