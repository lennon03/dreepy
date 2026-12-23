<script lang="ts">
  // "Add songs to queue": the library's search, each result with a + that puts it at the queue's end.
  import { player } from "../../core";
  import { lib } from "../../player/library.svelte";
  import { searchLibrary, searchTerms } from "../../player/search";
  import Icon from "../../player/ui/Icon.svelte";
  import Row from "./Row.svelte";
  import Sheet from "./Sheet.svelte";
  import { ui } from "./state.svelte";

  const MOST = 60;
  let query = $state("");
  const terms = $derived(searchTerms(query));
  const songs = $derived(terms.length ? searchLibrary(terms, MOST).tracks : lib.sortedTracks.slice(0, MOST));
  let added = $state.raw(new Set<number>());
  function add(t: (typeof songs)[number]) {
    player.addToQueue([t]);
    added = new Set(added).add(t.id);
  }
</script>
<Sheet label="Add songs to queue" onclose={() => (ui.adding = false)}>
  <div class="top"><input class="noswipe" type="text" bind:value={query} placeholder="Search your library" aria-label="Search songs to add" enterkeyhint="search" autocomplete="off" /></div>
  {#each songs as t (t.id)}
    <Row art={t.hasArt ? t.id : null} title={t.title} sub={t.artist} onpick={() => add(t)}>
      {#snippet end()}<button class="circ glass press" aria-label="Add {t.title}" onclick={(e) => { e.stopPropagation(); add(t); }}><Icon name={added.has(t.id) ? "check" : "plus"} size={20} /></button>{/snippet}
    </Row>
  {:else}<p>No results</p>{/each}
</Sheet>
<style>
  .top { position: sticky; top: 0; z-index: 1; padding: 0 4px 8px; }
  input { width: 100%; height: 44px; padding: 0 16px; border: 1px solid #ffffff1f; border-radius: 22px; background: #16161af2; font-size: 16px; user-select: text; }
  p { padding: 24px; text-align: center; color: var(--text2); }
  .circ { margin-right: 6px; }
</style>
