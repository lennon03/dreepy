<script lang="ts">
  import { app } from "../core";
  import { addToPlaylist, createPlaylist } from "./actions";
  import { lib } from "./library.svelte";
  import { nav, plural } from "./nav.svelte";
  import Palette, { type PaletteGroup } from "./ui/Palette.svelte";
  let { ids }: { ids: number[] } = $props();
  let query = $state("");
  const groups: PaletteGroup[] = $derived.by(() => {
    const q = query.trim(), songs = ids; // read now: picking closes the box, which clears the ids
    const items: PaletteGroup["items"] = app.playlists.filter((p) => p.name.toLowerCase().includes(q.toLowerCase())).map((p) => ({
      key: String(p.id), title: p.name, right: plural(p.trackIds.length, "track"),
      icon: p.id === lib.likedPlaylist?.id ? ("star" as const) : ("playlist" as const), pick: () => void addToPlaylist(p.id, songs),
    }));
    if (q && !app.playlists.some((p) => p.name.toLowerCase() === q.toLowerCase())) items.push({ key: "new", title: `Create "${q}"`, icon: "plus", pick: () => void createPlaylist(q, songs) });
    return [{ items }];
  });
</script>
<Palette bind:query placeholder="Add to playlist" {groups} empty="Type a name to create a playlist." onclose={() => (nav.addTo = null)} />
