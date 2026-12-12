<script lang="ts">
  import { player } from "../core";
  import type { Album } from "./library.svelte";
  import Art from "./Art.svelte";
  import Icon from "./Icon.svelte";
  import VirtualList from "./VirtualList.svelte";
  import { nav, openMenu } from "./nav.svelte";

  let { albums, showArtist = true }: { albums: Album[]; showArtist?: boolean } = $props();
  let w = $state(800);
  const TILE = 176, GAP = 16, PAD = 16;
  const cols = $derived(Math.max(1, Math.floor((w - PAD * 2 + GAP) / (TILE + GAP))));
  const tile = $derived(Math.floor((w - PAD * 2 - GAP * (cols - 1)) / cols));
  const rows = $derived.by(() => {
    const r: Album[][] = [];
    for (let i = 0; i < albums.length; i += cols) r.push(albums.slice(i, i + cols));
    return r;
  });
  const rowH = $derived(tile + 52 + GAP);
</script>
<div class="grid" bind:clientWidth={w}>
  {#key rowH}
  <VirtualList items={rows} rowHeight={rowH} overscan={2}>
    {#snippet row(r)}
      <div class="r" style="grid-template-columns:repeat({cols},{tile}px);gap:{GAP}px;height:{rowH}px;padding:0 {PAD}px">
        {#each r as a (a.key)}
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class="tile" oncontextmenu={(e) => openMenu(e, a.tracks)}>
            <button class="cover" onclick={() => nav.go({ kind: "album", key: a.key })} aria-label={a.title}>
              <Art id={a.artTrack?.id ?? null} size={tile} radius={8} />
              <span class="play" role="button" tabindex="-1" onclick={(e) => { e.stopPropagation(); player.playTracks(a.tracks, 0); }} onkeydown={() => {}}><Icon name="play" size={18} /></span>
            </button>
            <button class="name ellipsis" onclick={() => nav.go({ kind: "album", key: a.key })}>{a.title}</button>
            {#if showArtist}<button class="sub ellipsis" onclick={() => nav.go({ kind: "artist", name: a.artist })}>{a.artist}{a.year ? ` · ${a.year}` : ""}</button>
            {:else}<span class="sub ellipsis">{a.year ?? ""}</span>{/if}
          </div>
        {/each}
      </div>
    {/snippet}
  </VirtualList>
  {/key}
</div>
<style>
  .grid { height: 100%; min-height: 0; }
  .r { display: grid; align-content: start; }
  .tile { display: flex; flex-direction: column; min-width: 0; }
  .cover { position: relative; padding: 0; border: 0; background: none; border-radius: 8px; line-height: 0; }
  .play { position: absolute; right: 8px; bottom: 8px; width: 36px; height: 36px; border-radius: 50%; background: var(--primary); color: var(--primary-text); display: none; place-items: center; }
  .cover:hover .play { display: grid; }
  .play:hover { background: var(--primary-hover); }
  .name, .sub { background: none; border: 0; padding: 0; text-align: left; display: block; max-width: 100%; }
  .name { margin-top: 8px; font-weight: 600; }
  .name:hover { text-decoration: underline; }
  .sub { color: var(--text-2); font-size: 13px; }
  button.sub:hover { color: var(--text); }
</style>
