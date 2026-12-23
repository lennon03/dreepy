<script lang="ts">
  // Context menu, playlist name popover, confirm dialog and tooltip. One of each for the whole app.
  import { untrack } from "svelte";
  import { player } from "../../core";
  import { bit } from "../../core/output.svelte";
  import { createPlaylist, renamePlaylist } from "../actions";
  import { nav, type MenuItem } from "../nav.svelte";
  import Icon from "./Icon.svelte";
  import { tipState } from "./tip.svelte";
  import { pop } from "../../motion";

  // bit-perfect's guard: the player paused before a full-level song
  $effect(() => {
    if (!bit.warn) return;
    untrack(() => {
      bit.warn = false;
      nav.confirm = { title: "Full volume ahead", message: "Bit-perfect plays at full level, louder than what you just heard. Turn your DAC or amplifier down first.", label: "Play", run: () => player.playFull() };
    });
  });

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

  // Focus (A2). Whether the keyboard or the mouse was used last: a menu opened with the keyboard focuses an item,
  // and focus goes back to what opened it only after a keyboard close, so after a mouse click Space still plays.
  let kbd = false;
  const modality = (e: Event) => (kbd = e.type === "keydown");
  $effect(() => {
    addEventListener("keydown", modality, true); addEventListener("pointerdown", modality, true);
    return () => { removeEventListener("keydown", modality, true); removeEventListener("pointerdown", modality, true); };
  });
  // What had focus before the first overlay opened; a menu item that opens the confirm dialog keeps it.
  let opener: HTMLElement | null = null;
  const open = $derived(!!(m || p || nav.confirm));
  $effect.pre(() => {
    if (open && !opener) opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  });
  $effect(() => {
    if (open || !opener) return;
    const o = opener;
    opener = null;
    const lost = !document.activeElement || document.activeElement === document.body;
    if (kbd && lost && o.isConnected) o.focus();
  });

  // Menu keys: arrows, Home / End, first letter; Tab closes it. Enter and Space press the item (a button).
  let menuEl = $state<HTMLElement>();
  const items = () => [...(menuEl?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
  $effect(() => {
    if (!m || !menuEl) return;
    const all = items();
    const checked = m.items.findIndex((i) => i !== "sep" && i.checked);
    const at = checked < 0 ? 0 : m.items.slice(0, checked).filter((i) => i !== "sep").length;
    // Opened with the mouse, the menu itself takes focus, so no item looks picked until an arrow key is pressed.
    (kbd ? all[at] ?? menuEl : menuEl).focus();
  });
  function menukey(e: KeyboardEvent) {
    const all = items();
    const i = all.indexOf(document.activeElement as HTMLElement);
    let to = -1;
    if (e.key === "ArrowDown") to = (i + 1) % all.length;
    else if (e.key === "ArrowUp") to = i < 0 ? all.length - 1 : (i - 1 + all.length) % all.length;
    else if (e.key === "Home") to = 0;
    else if (e.key === "End") to = all.length - 1;
    else if (e.key === "Tab") { e.preventDefault(); nav.menu = null; return; }
    else if ((e.key === " " || e.key === "Enter") && i < 0) { e.preventDefault(); e.stopPropagation(); return; }
    else if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.altKey && !e.metaKey) {
      const k = e.key.toLowerCase();
      for (let n = 0; n < all.length && to < 0; n++) {
        const j = (i + 1 + n) % all.length;
        if (all[j].textContent?.trim().toLowerCase().startsWith(k)) to = j;
      }
    }
    if (to < 0) return;
    e.preventDefault();
    e.stopPropagation();
    all[to]?.focus();
  }

  // Confirm dialog: a native modal <dialog> (the page behind is inert), Cancel first so Enter does not delete.
  function modal(d: HTMLDialogElement) { d.showModal(); }
  // Tab and Shift+Tab go round inside the dialog instead of leaving it for the browser's own controls.
  function trap(e: KeyboardEvent) {
    if (e.key !== "Tab") return;
    const all = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("button:not(:disabled)")];
    const first = all[0], last = all.at(-1);
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
  }
  // A press on the backdrop (outside the box) cancels, like a click on the old grey layer.
  function outside(e: PointerEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) nav.confirm = null;
  }
</script>

{#if m}
  <div class="veil" role="presentation" onpointerdown={() => (nav.menu = null)} oncontextmenu={(e) => { e.preventDefault(); nav.menu = null; }}></div>
  <div class="elev menu" role="menu" tabindex="-1" bind:this={menuEl} onkeydown={menukey} bind:offsetWidth={mw} bind:offsetHeight={mh} use:pop
    style:left="{Math.max(4, Math.min(m.x, innerWidth - mw - 4))}px" style:top="{Math.max(4, Math.min(m.y, innerHeight - mh - 4))}px">
    {#each m.items as i}
      {#if i === "sep"}<div class="sep"></div>
      {:else}
        <button role="menuitem" tabindex="-1" onclick={() => run(i)} class:danger={armed === i}>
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
  <dialog class="elev dlg" role="alertdialog" aria-labelledby="dlg-title" aria-describedby="dlg-msg" use:modal onkeydown={trap} onpointerdown={outside}
    oncancel={(e) => { e.preventDefault(); nav.confirm = null; }}>
    <div class="sec-title" id="dlg-title">{c.title}</div>
    <p class="sec-sub" id="dlg-msg">{c.message}</p>
    <div><button class="btn" onclick={() => (nav.confirm = null)}>Cancel</button><button class="btn danger" onclick={() => { const run = c.run; nav.confirm = null; run(); }}>{c.label}</button></div>
  </dialog>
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
  .mt { min-width: 0; max-width: 360px; margin-left: 2px; padding-right: 8px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sep { height: 1px; margin: 2px 0; background: var(--elev-border); }
  .pop { position: fixed; z-index: 71; min-width: 250px; padding: 6px; display: flex; flex-direction: column; gap: 6px; }
  .pop div, .dlg div:last-child { display: flex; justify-content: flex-end; gap: 6px; }
  .menu:focus { outline: none; }
  .dlg { margin: auto; width: min(420px, calc(100vw - 24px)); max-width: none; padding: 12px 16px 16px; border-radius: 8px; color: var(--text); }
  .dlg::backdrop { background: #0000007a; }
  .dlg .sec-title { overflow-wrap: anywhere; }
  .dlg p { margin: 4px 0 16px; font-size: 14px; line-height: 20px; overflow-wrap: anywhere; user-select: text; } /* the message is the body, not a hint */
  .tt { position: fixed; z-index: 80; }
</style>
