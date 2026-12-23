<script lang="ts">
  import { trackMenu } from "./actions";
  import { albumKeyOf } from "./library.svelte";
  import { nav } from "./nav.svelte";
  import { searchLibrary, searchTerms } from "./search";
  import Palette, { type PaletteGroup } from "./ui/Palette.svelte";
  let query = $state("");
  let terms = $state.raw<string[]>([]);
  $effect(() => {
    const q = query;
    const t = setTimeout(() => (terms = searchTerms(q)), 80);
    return () => clearTimeout(t);
  });
  const found = $derived(searchLibrary(terms));
  const groups: PaletteGroup[] = $derived(!terms.length ? [] : [
    { name: "Artists", items: found.artists.map((a) => ({ key: "r" + a.name, title: a.name, icon: "users" as const, pick: () => nav.go({ kind: "artist" as const, name: a.name }) })) },
    { name: "Albums", items: found.albums.map((a) => ({ key: "a" + a.key, title: a.title, right: a.artist, art: a.artTrack?.id ?? null, pick: () => nav.go({ kind: "album" as const, key: a.key }) })) },
    { name: "Tracks", items: found.tracks.map((t) => ({ key: "t" + t.id, title: t.title, right: t.artist, art: t.hasArt ? t.id : null, pick: () => nav.go({ kind: "album" as const, key: albumKeyOf(t) }), menu: (e: MouseEvent) => nav.openMenu(e, trackMenu(t)) })) },
  ]);
</script>
<Palette bind:query placeholder="Search" {groups} empty={terms.length ? "No results" : "Type to search. Enter opens the album or artist, right click shows more."} onclose={() => (nav.searchOpen = false)} />
