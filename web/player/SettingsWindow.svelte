<script lang="ts">
  // settings.rs: a 1024x700 window over the player. Nothing behind it is blocked, so the bottom bar stays usable.
  import EqSettings from "../eq/EqSettings.svelte";
  import LibrarySettings from "./LibrarySettings.svelte";
  import { nav, type SettingsTab } from "./nav.svelte";
  import PlaybackSettings from "./PlaybackSettings.svelte";
  import SidebarItem from "./SidebarItem.svelte";
  import Icon from "./ui/Icon.svelte";
  import type { IconName } from "./ui/icons";
  import Scroll from "./ui/Scroll.svelte";

  const tabs: { id: SettingsTab; label: string; icon: IconName }[] = [
    { id: "library", label: "Library", icon: "books" },
    { id: "playback", label: "Playback", icon: "player-play" },
    { id: "equalizer", label: "Equalizer", icon: "adjustments" },
  ];
  const BAR = 72; // bottom bar and gaps, never covered
  let vw = $state(innerWidth), vh = $state(innerHeight);
  const w = $derived(Math.min(1024, vw - 12));
  const h = $derived(Math.min(700, vh - BAR - 6));
  let moved = $state<{ x: number; y: number } | null>(null);
  const x = $derived(Math.max(6, Math.min(moved?.x ?? (vw - w) / 2, vw - w - 6)));
  const y = $derived(Math.max(6, Math.min(moved?.y ?? (vh - h) / 2, vh - BAR - h)));
  function down(e: PointerEvent) {
    if ((e.target as HTMLElement).closest("button")) return;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const dx = e.clientX - x, dy = e.clientY - y;
    el.onpointermove = (m) => (moved = { x: m.clientX - dx, y: m.clientY - dy });
    el.onlostpointercapture = () => { el.onpointermove = null; };
  }
  const close = () => (nav.settings = null);
</script>
<svelte:window bind:innerWidth={vw} bind:innerHeight={vh} onkeydown={(e) => { if (e.key === "Escape" && !e.defaultPrevented) close(); }} />
<div class="win" role="dialog" aria-label="Settings" style="left:{x}px;top:{y}px;width:{w}px;height:{h}px">
  <div class="title" onpointerdown={down} role="presentation"><button aria-label="Close" onclick={close}><Icon name="x" size={14} /></button></div>
  <div class="body">
    <nav class="panel" aria-label="Settings">
      {#each tabs as t (t.id)}<SidebarItem icon={t.icon} label={t.label} active={nav.settings === t.id} onclick={() => (nav.settings = t.id)} />{/each}
    </nav>
    <section class="panel">
      {#if nav.settings === "equalizer"}<EqSettings />
      {:else}<Scroll memo={"settings:" + nav.settings}><div class="pad">{#if nav.settings === "library"}<LibrarySettings />{:else}<PlaybackSettings />{/if}</div></Scroll>{/if}
    </section>
  </div>
</div>
<style>
  .win { position: fixed; z-index: 40; display: flex; flex-direction: column; padding: 6px; background: var(--frame); border-radius: 8px; box-shadow: 0 0 0 1px #64748b33, 0 10px 30px #000000b0; }
  .title { flex: none; display: flex; justify-content: flex-end; height: 30px; touch-action: none; }
  .title button { display: flex; align-items: center; justify-content: center; width: 30px; height: 30px; border-radius: 4px; }
  .title button:hover { background: #a41717; }
  .title button:active { background: #650000; }
  .body { flex: 1; min-height: 0; display: flex; gap: 6px; margin-top: 6px; }
  nav { flex: none; width: 225px; padding: 8px; display: flex; flex-direction: column; gap: 2px; }
  section { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .pad { padding: 16px; }
  @media (max-width: 820px) { nav { width: 150px; } }
</style>
