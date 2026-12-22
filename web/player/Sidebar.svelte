<script lang="ts">
  import { app } from "../core";
  import { install, installApp } from "../core/install.svelte";
  import type { Playlist } from "../../shared/types";
  import { playlistMenu } from "./actions";
  import { lib, LIKED } from "./library.svelte";
  import { nav, plural, type View } from "./nav.svelte";
  import SidebarItem from "./SidebarItem.svelte";
  import Visualizer from "./Visualizer.svelte";
  import LoudPicture from "../eq/LoudPicture.svelte";
  import PlaceMenu from "./PlaceMenu.svelte";
  import Icon from "./ui/Icon.svelte";
  import Scroll from "./ui/Scroll.svelte";
  import { tip } from "./ui/tip.svelte";

  const collapsed = $derived(nav.ui.collapsed && !nav.phone);
  const v = $derived(nav.view);
  const playlists = $derived(app.playlists.filter((p) => p.id !== lib.likedPlaylist?.id));
  const go = (view: View) => () => nav.go(view);
  function menu(e: MouseEvent, p: Playlist) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    nav.openMenu(e, playlistMenu(p, p.trackIds.map((i) => lib.trackById.get(i)).filter((t) => !!t), { x: r.right + 12, y: r.top }));
  }
  function add(e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    nav.popover = { x: r.right + 12, y: r.top, id: null, value: "", add: [] };
  }
</script>
<nav class="panel" data-tour="sidebar" class:collapsed style:width="{collapsed ? 52 : nav.ui.size.sidebar}px" aria-label="Library">
  <div class="search"><SidebarItem icon="search" label="Search" {collapsed} onclick={() => { nav.drawer = false; nav.searchOpen = true; }} /></div>
  <SidebarItem icon="disc" label="Albums" {collapsed} active={v.kind === "albums" || v.kind === "album"} onclick={go({ kind: "albums" })} />
  <SidebarItem icon="users" label="Artists" {collapsed} active={v.kind === "artists" || v.kind === "artist"} onclick={go({ kind: "artists" })} />
  <SidebarItem icon="music" label="Tracks" {collapsed} active={v.kind === "tracks"} onclick={go({ kind: "tracks" })} />
  <div class="sep"></div>
  <Scroll>
    <div class="lists">
      <SidebarItem icon="star" label={LIKED} sub={plural(lib.liked.size, "track")} {collapsed} active={v.kind === "liked"} onclick={go({ kind: "liked" })}
        oncontextmenu={(e) => { if (lib.likedPlaylist) menu(e, lib.likedPlaylist); else e.preventDefault(); }} />
      {#each playlists as p (p.id)}
        <SidebarItem icon="playlist" label={p.name} sub={plural(p.trackIds.length, "track")} {collapsed} active={v.kind === "playlist" && v.id === p.id}
          onclick={go({ kind: "playlist", id: p.id })} oncontextmenu={(e) => menu(e, p)} />
      {/each}
      <SidebarItem icon="plus" label="New Playlist" {collapsed} onclick={add} />
    </div>
  </Scroll>
  {#if !collapsed}{#if nav.bigGainBars}<div class="gb"><LoudPicture height={118} /></div>{:else if nav.ui.sidebarVis !== "gain"}<Visualizer mode={nav.ui.sidebarVis} />{/if}{/if}
  <SidebarItem icon="book" label="Guide" {collapsed} onclick={() => location.assign("/docs")} />
  {#if install.show}<SidebarItem icon="layout-grid" label="Home" {collapsed} onclick={() => location.assign("/")} />{/if}
  {#if install.show}<SidebarItem icon="download" label="Install app" {collapsed} onclick={installApp} />{/if}
  <PlaceMenu {collapsed} />
  <div class="foot">
    <button class="nav-btn" style="width:36px;height:34px" onclick={() => { if (nav.phone) nav.drawer = false; else nav.ui.collapsed = !collapsed; }} use:tip={nav.phone ? "Close menu" : collapsed ? "Expand Sidebar" : "Collapse Sidebar"}>
      <Icon name={collapsed ? "layout-sidebar-inactive" : "layout-sidebar"} />
    </button>
    {#if !collapsed}<span>{app.scan.running ? `Scanning ${app.scan.done} / ${app.scan.total || "?"}` : plural(app.tracks.length, "track")}</span>{/if}
  </div>
</nav>
<style>
  nav { flex: none; display: flex; flex-direction: column; gap: 2px; padding: 6px; }
  .collapsed { align-items: center; }
  .search { width: 100%; flex: none; margin-bottom: 6px; padding: 1px 0; border-radius: 6px; background: var(--bg2); }
  .collapsed .search { width: auto; }
  .sep { flex: none; width: 100%; margin: 4px 0; border-bottom: 1px solid var(--border); }
  .lists { display: flex; flex-direction: column; gap: 2px; }
  .collapsed :global(.wrap) { width: 36px; }
  .gb { flex: none; margin: 8px 6px 10px; }
  .foot { flex: none; display: flex; align-items: flex-end; }
  .foot span { margin: 0 6px 6px auto; font-size: 12px; color: var(--text2); }
</style>
