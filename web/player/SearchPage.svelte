<script lang="ts">
  import { app } from "../core";
  import PageHeader from "./PageHeader.svelte";
  import TrackList from "./TrackList.svelte";
  import Icon from "./Icon.svelte";
  import { lib } from "./library.svelte";
  import { nav } from "./nav.svelte";
  let input: HTMLInputElement;
  let q = $state(nav.searchQuery);
  let applied = $state(nav.searchQuery);
  let timer: ReturnType<typeof setTimeout> | undefined;
  function onInput() {
    nav.searchQuery = q;
    clearTimeout(timer);
    timer = setTimeout(() => (applied = q), 120);
  }
  $effect(() => { nav.searchFocus; input?.focus(); input?.select(); });
  const terms = $derived(applied.toLowerCase().split(/\s+/).filter(Boolean));
  const results = $derived.by(() => {
    if (!terms.length) return [];
    const hs = lib.haystack, ts = app.tracks, out = [];
    for (let i = 0; i < ts.length; i++) if (terms.every((t) => hs[i].includes(t))) out.push(ts[i]);
    return out;
  });
  const albums = $derived(terms.length ? lib.albums.filter((a) => terms.every((t) => `${a.title} ${a.artist}`.toLowerCase().includes(t))).slice(0, 8) : []);
  const artists = $derived(terms.length ? lib.artists.filter((a) => terms.every((t) => a.name.toLowerCase().includes(t))).slice(0, 8) : []);
</script>
<PageHeader title="Search" />
<div class="bar"><Icon name="search" /><input class="input" bind:this={input} bind:value={q} oninput={onInput} placeholder="Search title, artist or album" /></div>
{#if albums.length || artists.length}
  <div class="chips">
    {#each artists as a (a.name)}<button class="btn" onclick={() => nav.go({ kind: "artist", name: a.name })}>{a.name}</button>{/each}
    {#each albums as a (a.key)}<button class="btn" onclick={() => nav.go({ kind: "album", key: a.key })}>{a.title} <span class="muted">· {a.artist}</span></button>{/each}
  </div>
{/if}
<div class="body">
  {#if !terms.length}<div class="empty">Type to search {app.tracks.length} tracks. Ctrl+K or Ctrl+F opens this page.</div>
  {:else}<TrackList tracks={results} empty={`No results for "${applied}"`} />{/if}
</div>
<style>
  .bar { display: flex; align-items: center; gap: 10px; padding: 12px 16px; color: var(--text-2); flex: none; }
  .chips { display: flex; gap: 8px; flex-wrap: wrap; padding: 0 16px 12px; flex: none; }
  .body { flex: 1; min-height: 0; }
</style>
