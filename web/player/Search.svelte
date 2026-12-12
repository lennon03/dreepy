<script lang="ts">
  import { app } from "../core";
  import { trackMenu } from "./actions";
  import { albumKeyOf, lib } from "./library.svelte";
  import { nav } from "./nav.svelte";
  import Palette, { type PaletteGroup } from "./ui/Palette.svelte";
  let query = $state("");
  let terms = $state.raw<string[]>([]);
  $effect(() => {
    const q = query;
    const t = setTimeout(() => (terms = q.toLowerCase().split(/\s+/).filter(Boolean)), 80);
    return () => clearTimeout(t);
  });
  const MAX = 30;
  function take<T>(list: T[], text: (x: T, i: number) => string): T[] {
    const out: T[] = [];
    for (let i = 0; i < list.length && out.length < MAX; i++) { const s = text(list[i], i); if (terms.every((t) => s.includes(t))) out.push(list[i]); }
    return out;
  }
  const groups: PaletteGroup[] = $derived(!terms.length ? [] : [
    { name: "Artists", items: take(lib.artists, (a) => a.name.toLowerCase()).map((a) => ({ key: "r" + a.name, title: a.name, icon: "users" as const, pick: () => nav.go({ kind: "artist" as const, name: a.name }) })) },
    { name: "Albums", items: take(lib.albums, (a) => `${a.title} ${a.artist}`.toLowerCase()).map((a) => ({ key: "a" + a.key, title: a.title, right: a.artist, art: a.artTrack?.id ?? null, pick: () => nav.go({ kind: "album" as const, key: a.key }) })) },
    { name: "Tracks", items: take(app.tracks, (_, i) => lib.haystack[i]).map((t) => ({ key: "t" + t.id, title: t.title, right: t.artist, art: t.hasArt ? t.id : null, pick: () => nav.go({ kind: "album" as const, key: albumKeyOf(t) }), menu: (e: MouseEvent) => nav.openMenu(e, trackMenu(t)) })) },
  ]);
</script>
<Palette bind:query placeholder="Search" {groups} empty={terms.length ? "No results" : "Type to search. Enter opens the album or artist, right click shows more."} onclose={() => (nav.searchOpen = false)} />
