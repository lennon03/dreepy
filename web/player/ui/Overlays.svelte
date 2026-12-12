<script lang="ts">
  // Context menu, playlist name popover, confirm dialog and tooltip. One of each for the whole app.
  import { createPlaylist, renamePlaylist } from "../actions";
  import { nav, type MenuItem } from "../nav.svelte";
  import Icon from "./Icon.svelte";
  import { tipState } from "./tip.svelte";

  let armed = $state<MenuItem | null>(null);
  let mw = $state(0), mh = $state(0), pw = $state(0), ph = $state(0), tw = $state(0);
  const m = $derived(nav.menu);
  const p = $derived(nav.popover);
  $effect(() => { nav.menu; armed = null; });
  function run(i: MenuItem) {
    if (i.confirm && armed !== i) { armed = i; return; }
    nav.menu = null;
    i.run();
  }
  function submit() {
    const name = p?.value.trim();
    if (!p || !name) return;
    const { id, add } = p;
    nav.popover = null;
    void (id === null ? createPlaylist(name, add) : renamePlaylist(id, name));
  }
  const focus = (n: HTMLInputElement) => { n.focus(); n.select(); };
  function key(e: KeyboardEvent) {
    if (e.key !== "Escape" || !(nav.menu || nav.popover || nav.confirm)) return;
    e.stopImmediatePropagation();
    nav.menu = nav.popover = nav.confirm = null;
  }
  $effect(() => { addEventListener("keydown", key, true); return () => removeEventListener("keydown", key, true); });
</script>

{#if m}
  <div class="veil" role="presentation" onpointerdown={() => (nav.menu = null)} oncontextmenu={(e) => { e.preventDefault(); nav.menu = null; }}></div>
  <div class="elev menu" role="menu" bind:offsetWidth={mw} bind:offsetHeight={mh}
    style:left="{Math.max(4, Math.min(m.x, innerWidth - mw - 4))}px" style:top="{Math.max(4, Math.min(m.y, innerHeight - mh - 4))}px">
    {#each m.items as i}
      {#if i === "sep"}<div class="sep"></div>
      {:else}
        <button role="menuitem" onclick={() => run(i)} class:danger={armed === i}>
          <span class="mi">{#if i.checked}<Icon name="check" size={18} />{:else if i.icon}<Icon name={i.icon} size={18} />{/if}</span>
          {#if i.curve}<svg class="cv" width="18" height="14" viewBox="0 0 18 14" aria-hidden="true"><path d={i.curve} fill="none" stroke="currentColor" stroke-width="1.5" /></svg>{/if}
          <span class="mt">{armed === i ? i.confirm : i.label}</span>
        </button>
      {/if}
    {/each}
  </div>
{/if}

{#if p}
  <div class="veil" role="presentation" onpointerdown={() => (nav.popover = null)}></div>
  <form class="elev pop" bind:offsetWidth={pw} bind:offsetHeight={ph} onsubmit={(e) => { e.preventDefault(); submit(); }}
    style:left="{Math.max(6, Math.min(p.x, innerWidth - pw - 6))}px" style:top="{Math.max(6, Math.min(p.y, innerHeight - ph - 6))}px">
    <input class="input" bind:value={p.value} maxlength="200" placeholder="Playlist name" aria-label="Playlist name" use:focus />
    <div><button type="button" class="btn" onclick={() => (nav.popover = null)}>Cancel</button><button class="btn primary" disabled={!p.value.trim()}>{p.id === null ? "Create" : "Rename"}</button></div>
  </form>
{/if}

{#if nav.confirm}
  {@const c = nav.confirm}
  <div class="modal" role="presentation" onpointerdown={(e) => { if (e.target === e.currentTarget) nav.confirm = null; }}>
    <div class="elev dlg" role="alertdialog" aria-label={c.title}>
      <div class="sec-title">{c.title}</div>
      <p class="sec-sub">{c.message}</p>
      <div><button class="btn" onclick={() => (nav.confirm = null)}>Cancel</button><button class="btn danger" onclick={() => { const run = c.run; nav.confirm = null; run(); }}>{c.label}</button></div>
    </div>
  </div>
{/if}

{#if tipState.text !== null}
  <div class="elev tipbox tt" bind:offsetWidth={tw} style:left="{Math.max(6, Math.min(tipState.x - tw / 2, innerWidth - tw - 6))}px" style:top="{tipState.y}px">{tipState.text}</div>
{/if}

<style>
  .veil { position: fixed; inset: 0; z-index: 70; }
  .menu { position: fixed; z-index: 71; min-width: 200px; padding: 2px; display: flex; flex-direction: column; gap: 1px; box-shadow: var(--shadow-sm); }
  .menu button { display: flex; align-items: center; padding: 4px 5px 5px; font-size: 14px; line-height: 17.6px; border: 1px solid transparent; border-radius: 4px; }
  .menu button:hover { background: var(--nav-hover); }
  .menu button:active { background: var(--menu-active); }
  .menu .danger { color: var(--error); }
  .mi { width: 18px; height: 18px; margin-right: 7px; color: var(--text2); flex: none; }
  .danger .mi { color: inherit; }
  .cv { flex: none; margin-right: 7px; }
  .mt { margin-left: 2px; padding-right: 8px; white-space: nowrap; }
  .sep { height: 1px; margin: 2px 0; background: var(--elev-border); }
  .pop { position: fixed; z-index: 71; min-width: 250px; padding: 6px; display: flex; flex-direction: column; gap: 6px; }
  .pop div, .dlg div:last-child { display: flex; justify-content: flex-end; gap: 6px; }
  .modal { position: fixed; inset: 0; z-index: 72; display: flex; background: #0000007a; }
  .dlg { margin: auto; width: min(420px, calc(100vw - 24px)); padding: 12px 16px 16px; border-radius: 8px; }
  .dlg p { margin: 4px 0 16px; overflow-wrap: anywhere; user-select: text; }
  .tt { position: fixed; z-index: 80; }
</style>
