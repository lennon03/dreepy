<script lang="ts">
  // A/B songs: a short list of songs (about 5 is good) to switch between with one click while configuring.
  // The list is app.settings.abIds, saved with the other settings. "Edit" reorders and removes; "Add song" searches the library, "Add current song" takes the playing one, "Add songs from queue" the play queue, "Add playlist" a playlist (up to 12 songs in all).
  import { app, player } from "../core";
  import { addToAb } from "../player/actions";
  import Icon from "../player/ui/Icon.svelte";
  import Art from "../player/ui/Art.svelte";
  import Palette, { type PaletteGroup } from "../player/ui/Palette.svelte";
  import type { Track } from "../../shared/types";

  const tracks = $derived(app.settings.abIds.map((id) => app.tracks.find((t) => t.id === id)).filter((t): t is Track => !!t));
  let edit = $state(false);
  let adding = $state<false | "song" | "playlist">(false);
  let query = $state("");
  const byId = (ids: number[]) => ids.map((id) => app.tracks.find((t) => t.id === id)).filter((t): t is Track => !!t);
  const groups: PaletteGroup[] = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (adding === "playlist") {
      const items = app.playlists.filter((p) => p.trackIds.length && (!q || p.name.toLowerCase().includes(q)))
        .map((p) => ({ key: String(p.id), title: p.name, right: `${p.trackIds.length} songs`, art: p.trackIds[0], pick: () => addToAb(byId(p.trackIds)) }));
      return [{ items }];
    }
    const items = app.tracks.filter((t) => !app.settings.abIds.includes(t.id) && (!q || `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(q))).slice(0, 50)
      .map((t) => ({ key: String(t.id), title: t.title, right: t.artist, art: t.id, pick: () => addToAb([t]) }));
    return [{ items }];
  });
  /** One click: plays that song (the queue becomes the A/B list, so the player's next/prev also A/B). Restarts the song. */
  function play(i: number) {
    const same = player.queue.length === tracks.length && player.queue.every((q, k) => q.id === tracks[k]!.id);
    if (same) player.jumpTo(i); else player.playTracks(tracks, i);
  }
  const remove = (id: number) => { const a = app.settings.abIds; a.splice(a.indexOf(id), 1); };
  function move(i: number, d: number) { const a = app.settings.abIds; if (i + d >= 0 && i + d < a.length) [a[i], a[i + d]] = [a[i + d]!, a[i]!]; }
</script>

<div class="ab panel">
  <span class="lab">A/B songs</span>
  <div class="items">
    {#each tracks as t, i (t.id)}
      {@const on = player.current?.id === t.id}
      <div class="chip" class:on>
        <button class="pick" onclick={() => play(i)} title="{t.title} - {t.artist}"><Art id={t.id} size={20} radius={3} /><b>{String.fromCharCode(65 + i)}</b><span class="ellipsis">{t.title}</span></button>
        {#if edit}
          <button class="mini" aria-label="Move left" disabled={i === 0} onclick={() => move(i, -1)}><Icon name="chevron-up" size={14} /></button>
          <button class="mini" aria-label="Move right" disabled={i === tracks.length - 1} onclick={() => move(i, 1)}><Icon name="chevron-down" size={14} /></button>
          <button class="mini" aria-label="Remove" onclick={() => remove(t.id)}><Icon name="x" size={14} /></button>
        {/if}
      </div>
    {:else}
      <span class="hint">Pick about 5 songs to switch between while you listen. Right click a song for "Add to A/B songs".</span>
    {/each}
  </div>
  {#if app.settings.abIds.length < 12}
    <button class="btn" onclick={() => (adding = "song")}>Add song</button>
    <button class="btn" disabled={!player.current || app.settings.abIds.includes(player.current.id)} onclick={() => player.current && addToAb([player.current])}>Add current song</button>
    <button class="btn" disabled={!player.queue.length} onclick={() => addToAb(player.queue)} title="Add the songs of the play queue (up to 12 in all)">Add songs from queue</button>
    <button class="btn" disabled={!app.playlists.length} onclick={() => (adding = "playlist")}>Add playlist</button>
  {/if}
  {#if tracks.length}<button class="btn" class:on={edit} onclick={() => (edit = !edit)}>{edit ? "Done" : "Edit"}</button>{/if}
</div>
{#if adding}<Palette bind:query placeholder={adding === "playlist" ? "Add a playlist's songs to A/B" : "Add a song to A/B"} {groups} empty={adding === "playlist" ? "No playlists found." : "No songs found."} onclose={() => { adding = false; query = ""; }} />{/if}

<style>
  .ab { flex: none; display: flex; align-items: center; gap: 8px; padding: 6px 12px; min-height: 40px; }
  .lab { flex: none; font-size: 13px; font-weight: 700; color: var(--text2); }
  .items { flex: 1; min-width: 0; display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; }
  .hint { font-size: 13px; color: var(--text2); white-space: nowrap; }
  .chip { flex: none; display: flex; align-items: center; border: 1px solid var(--line); border-radius: 6px; max-width: 220px; }
  .chip.on { border-color: var(--accent, currentColor); background: var(--palette-hover); }
  .pick { display: flex; align-items: center; gap: 6px; min-width: 0; padding: 3px 8px 3px 4px; font-size: 13px; }
  .pick b { color: var(--text2); }
  .mini { display: flex; padding: 3px; }
  .mini:disabled { opacity: 0.3; }
</style>
