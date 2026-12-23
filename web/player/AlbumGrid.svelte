<script lang="ts">
  // uniform_grid.rs + grid_item.rs. `plain` draws every tile (artist page), otherwise only the rows on screen.
  import { host } from "../core/host";
  import { albumMenu } from "./actions";
  import type { Album } from "./library.svelte";
  import { nav } from "./nav.svelte";
  import Art from "./ui/Art.svelte";
  import Scroll from "./ui/Scroll.svelte";
  let { albums, plain = false, sub, memo }: { albums: Album[]; plain?: boolean; sub: (a: Album) => string; memo?: string } = $props();
  const MIN = host.app ? 130 : 192, EXTRA = 50; // the app: two columns on a phone, three on a wide one
  let w = $state(0), h = $state(0), top = $state(0);
  const cols = $derived(Math.max(1, Math.floor(w / MIN)));
  const rowH = $derived(w / cols + EXTRA);
  const rows = $derived(Math.ceil(albums.length / cols));
  const first = $derived(plain || !w ? 0 : Math.max(0, Math.floor((top - 4) / rowH) - 2));
  const last = $derived(!w ? 0 : plain ? rows : Math.min(rows, Math.ceil((top + (h || 900)) / rowH) + 2));
  const shown = $derived(albums.slice(first * cols, last * cols));
</script>
{#snippet grid()}
  <div class="pad" class:plain>
    <div bind:clientWidth={w} style="height:{rows * rowH}px;position:relative">
      <div class="grid" style="top:{first * rowH}px;grid-template-columns:repeat({cols},minmax(0,1fr));grid-auto-rows:{rowH}px">
        {#each shown as a (a.key)}
          <button class="tile" onclick={() => nav.go({ kind: "album", key: a.key })} oncontextmenu={(e) => nav.openMenu(e, albumMenu(a, !plain))}>
            <div class="art"><Art id={a.artTrack?.id ?? null} /></div>
            <span class="ellipsis t">{a.title}</span>
            <span class="ellipsis s">{sub(a)}</span>
          </button>
        {/each}
      </div>
    </div>
  </div>
{/snippet}
{#if plain}{@render grid()}{:else}<Scroll bind:top bind:height={h} {memo}>{@render grid()}</Scroll>{/if}
<style>
  .pad { padding: 4px; }
  .plain { padding: 2px 4px 10px; }
  .grid { position: absolute; left: 0; right: 0; display: grid; }
  .tile { display: flex; flex-direction: column; min-width: 0; padding: 8px; border-radius: 8px; }
  .tile:hover { background: var(--nav-hover); }
  .tile:active { background: var(--nav-active); }
  .art { flex: 1; min-height: 0; display: flex; }
  .art > :global(.art) { width: 100%; height: 100%; }
  .t { margin-top: 8px; font-size: 14px; line-height: 17px; font-weight: 700; }
  .s { font-size: 12px; line-height: 17px; color: var(--text2); min-height: 17px; }
</style>
