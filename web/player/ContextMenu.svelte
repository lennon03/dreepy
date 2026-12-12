<script lang="ts">
  import { app, player } from "../core";
  import { nav } from "./nav.svelte";
  import { lib } from "./library.svelte";
  import { addToPlaylist, newPlaylist, setPlaylistTracks } from "./actions";
  let sub = $state(false);
  let el = $state<HTMLDivElement>();
  const m = $derived(nav.menu);
  $effect(() => { m; sub = false; });
  const pos = $derived.by(() => {
    if (!m) return { x: 0, y: 0 };
    const w = el?.offsetWidth ?? 220, h = el?.offsetHeight ?? 200;
    return { x: Math.max(4, Math.min(m.x, innerWidth - w - 4)), y: Math.max(4, Math.min(m.y, innerHeight - h - 4)) };
  });
  const close = () => (nav.menu = null);
  function removeFromPlaylist() {
    if (!m || m.playlistId === undefined || m.index === undefined) return;
    const p = app.playlists.find((x) => x.id === m.playlistId);
    if (!p) return;
    const ids = p.trackIds.filter((i) => lib.trackById.has(i));
    ids.splice(m.index, 1);
    setPlaylistTracks(p.id, ids);
    close();
  }
</script>
<svelte:window onclick={close} onkeydown={(e) => e.key === "Escape" && close()} onblur={close} />
{#if m}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="menu" bind:this={el} style="left:{pos.x}px;top:{pos.y}px" onclick={(e) => e.stopPropagation()}>
    <button onclick={() => { player.playTracks(m.tracks, 0); close(); }}>Play</button>
    <button onclick={() => { player.playNext(m.tracks); close(); }}>Play next</button>
    <button onclick={() => { player.addToQueue(m.tracks); close(); }}>Add to queue</button>
    <button onclick={() => (sub = !sub)}>Add to playlist {sub ? "▾" : "▸"}</button>
    {#if sub}
      <div class="subs">
        <button onclick={() => { const ids = m.tracks.map((t) => t.id); close(); newPlaylist(ids); }}>+ New playlist...</button>
        {#each app.playlists as p (p.id)}<button class="ellipsis" onclick={() => { addToPlaylist(p.id, m.tracks.map((t) => t.id)); close(); }}>{p.name}</button>{/each}
      </div>
    {/if}
    {#if m.playlistId !== undefined}<button class="warn" onclick={removeFromPlaylist}>Remove from playlist</button>{/if}
  </div>
{/if}
<style>
  .menu { position: fixed; z-index: 100; min-width: 200px; max-width: 280px; background: var(--elevated); border: 1px solid var(--elevated-border); border-radius: 8px; padding: 4px; box-shadow: 0 8px 24px #000a; display: flex; flex-direction: column; max-height: 80vh; overflow-y: auto; }
  button { background: none; border: 1px solid transparent; border-radius: 5px; padding: 6px 10px; text-align: left; }
  button:hover { background: var(--menu-hover); border-color: var(--border); }
  .subs { margin: 2px 0 2px 10px; padding-left: 6px; border-left: 1px solid var(--border); display: flex; flex-direction: column; }
  .warn { color: var(--error); }
</style>
