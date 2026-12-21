<script lang="ts">
  // Compare songs: a short list of songs to switch between with one click while tuning. Always there in Set by ear; on the other pages once it has a song.
  // The list is app.settings.abIds, saved with the other settings, up to 12 songs.
  import { app, player } from "../core";
  import { addToAb } from "../player/actions";
  import { nav, type Menu } from "../player/nav.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import Art from "../player/ui/Art.svelte";
  import Palette, { type PaletteGroup } from "../player/ui/Palette.svelte";
  import type { Track } from "../../shared/types";

  const tracks = $derived(app.settings.abIds.map((id) => app.tracks.find((t) => t.id === id)).filter((t): t is Track => !!t));
  let { always = false }: { always?: boolean } = $props();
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
  const addMenu = (): Menu => [
    ...(player.current && !app.settings.abIds.includes(player.current.id) ? [{ label: "The song that plays", run: () => { addToAb([player.current!]); } }] : []),
    { label: "A song…", run: () => { adding = "song"; } },
    ...(player.queue.length ? [{ label: "The play queue", run: () => { addToAb(player.queue); } }] : []),
    ...(app.playlists.length ? [{ label: "A playlist…", run: () => { adding = "playlist"; } }] : []),
  ];
  const remove = (id: number) => { const a = app.settings.abIds; a.splice(a.indexOf(id), 1); };
  function move(i: number, d: number) { const a = app.settings.abIds; if (i + d >= 0 && i + d < a.length) [a[i], a[i + d]] = [a[i + d]!, a[i]!]; }
</script>

{#if tracks.length || always}
<div class="ab panel">
  <span class="lab">Compare songs</span>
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
    {:else}<span class="hint">Pick a few songs to switch between while you tune</span>{/each}
  </div>
  {#if app.settings.abIds.length < 12}
    {#if always && player.current && !app.settings.abIds.includes(player.current.id)}<button class="btn" onclick={() => addToAb([player.current!])}>Add this song</button>{/if}
    <button class="btn" aria-haspopup="menu" onclick={(e) => nav.openMenuAt(e, addMenu())}><Icon name="plus" size={14} />Add</button>
  {/if}
  {#if tracks.length}<button class="btn" class:on={edit} onclick={() => (edit = !edit)}>{edit ? "Done" : "Edit"}</button>{/if}
</div>
{/if}
{#if adding}<Palette bind:query placeholder={adding === "playlist" ? "Add a playlist to compare" : "Add a song to compare"} {groups} empty={adding === "playlist" ? "No playlists found." : "No songs found."} onclose={() => { adding = false; query = ""; }} />{/if}

<style>
  .ab { flex: none; display: flex; align-items: center; gap: 8px; padding: 6px 12px; min-height: 40px; }
  .lab { flex: none; font-size: 13px; font-weight: 700; color: var(--text2); }
  .items { flex: 1; min-width: 0; display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; }
  .hint { font-size: 13px; color: var(--text2); white-space: nowrap; }
  @media (max-width: 700px) { .hint { display: none; } }
  .chip { flex: none; display: flex; align-items: center; border: 1px solid var(--line); border-radius: 6px; max-width: 220px; }
  .chip.on { border-color: var(--accent, currentColor); background: var(--palette-hover); }
  .pick { display: flex; align-items: center; gap: 6px; min-width: 0; padding: 3px 8px 3px 4px; font-size: 13px; }
  .pick b { color: var(--text2); }
  .mini { display: flex; padding: 3px; }
  .mini:disabled { opacity: 0.3; }
</style>
