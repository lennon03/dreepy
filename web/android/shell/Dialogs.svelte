<script lang="ts">
  // What the web shows as a popover, a dialog or a palette, from the bottom here: the playlist's name (nav.popover), the confirm
  // dialog (nav.confirm) and "Add to playlist" (nav.addTo).
  import { app } from "../../core";
  import { addToPlaylist, createPlaylist, renamePlaylist } from "../../player/actions";
  import { lib } from "../../player/library.svelte";
  import { nav, plural } from "../../player/nav.svelte";
  import Icon from "../../player/ui/Icon.svelte";
  import Sheet from "./Sheet.svelte";

  function submit() {
    const p = nav.popover, name = p?.value.trim();
    if (!p || !name) return;
    nav.popover = null;
    void (p.id === null ? createPlaylist(name, p.add) : renamePlaylist(p.id, name));
  }
  const focus = (n: HTMLInputElement) => { n.focus(); n.select(); };
  function add(id: number) {
    const ids = nav.addTo;
    nav.addTo = null;
    if (ids) void addToPlaylist(id, ids);
  }
  function create() {
    const ids = nav.addTo ?? [];
    nav.addTo = null;
    nav.popover = { x: 0, y: 0, id: null, value: "", add: ids };
  }
</script>
{#if nav.addTo}
  <Sheet label="Add to playlist" onclose={() => (nav.addTo = null)}>
    <h2>Add to playlist</h2>
    <button class="pick press" onclick={create}><span class="mi"><Icon name="plus" size={20} /></span>New Playlist</button>
    {#each app.playlists as p (p.id)}
      <button class="pick press" onclick={() => add(p.id)}>
        <span class="mi"><Icon name={p.id === lib.likedPlaylist?.id ? "star" : "playlist"} size={20} /></span>
        <span class="ellipsis name">{p.name}</span><span class="n">{plural(p.trackIds.length, "track")}</span>
      </button>
    {/each}
  </Sheet>
{/if}
{#if nav.popover}
  <Sheet label="Playlist name" onclose={() => (nav.popover = null)}>
    <h2>{nav.popover?.id === null ? "New playlist" : "Rename playlist"}</h2>
    <form onsubmit={(e) => { e.preventDefault(); submit(); }}>
      {#if nav.popover}<input class="input noswipe" bind:value={nav.popover.value} maxlength="200" placeholder="Playlist name" aria-label="Playlist name" enterkeyhint="done" use:focus />{/if}
      <div class="end">
        <button type="button" class="btn lg" onclick={() => (nav.popover = null)}>Cancel</button>
        <button class="btn lg primary" disabled={!nav.popover?.value.trim()}>{nav.popover?.id === null ? "Create" : "Rename"}</button>
      </div>
    </form>
  </Sheet>
{/if}
{#if nav.confirm}
  <Sheet label={nav.confirm?.title ?? ""} role="alertdialog" onclose={() => (nav.confirm = null)}>
    <h2>{nav.confirm?.title}</h2>
    <p>{nav.confirm?.message}</p>
    <div class="end">
      <button class="btn lg" onclick={() => (nav.confirm = null)}>Cancel</button>
      <button class="btn lg danger" onclick={() => { const run = nav.confirm?.run; nav.confirm = null; run?.(); }}>{nav.confirm?.label}</button>
    </div>
  </Sheet>
{/if}
<style>
  h2 { margin: 4px 12px 10px; font-size: 18px; font-weight: 700; overflow-wrap: anywhere; }
  p { margin: 0 12px 16px; font-size: 14px; line-height: 20px; color: var(--text2); overflow-wrap: anywhere; }
  form { display: flex; flex-direction: column; gap: 12px; }
  .input { align-self: stretch; width: auto; margin: 0 12px; height: 44px; font-size: 16px; }
  .end { display: flex; justify-content: flex-end; gap: 8px; padding: 0 12px 4px; }
  .name { flex: 1; }
  .n { flex: none; font-size: 13px; color: var(--text2); }
</style>
