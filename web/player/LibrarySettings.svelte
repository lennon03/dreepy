<script lang="ts">
  // settings/library.rs
  import type { ReplayGainStatus } from "../../shared/types";
  import { api, app } from "../core";
  import { report } from "./actions";
  import { nav, plural } from "./nav.svelte";
  import Icon from "./ui/Icon.svelte";
  import Seg from "./ui/Seg.svelte";
  import { tip } from "./ui/tip.svelte";
  let path = $state("");
  let busy = $state(false);
  async function pick() { busy = true; try { await api.pickFolder(); } catch (e) { report(e); } busy = false; }
  async function add() { try { await api.addFolder(path.trim()); path = ""; } catch (e) { report(e); } }
  const remove = (id: number, p: string) => (nav.confirm = { title: "Remove folder", message: `Remove ${p} from the library? Your files are not deleted.`, label: "Remove", run: () => void api.removeFolder(id).catch(report) });
  const s = $derived(app.scan);

  // ----- Saving measured gains -----
  // The app always measures songs without a gain; "App and files" also writes the tags (the server does it by itself).
  let rg = $state<ReplayGainStatus | null>(null);
  const poll = () => api.replayGain().then((r) => { const was = rg?.running; rg = r; if (was && !r.running) void api.refreshTracks(); }).catch(report);
  // Read again when the library changes, and once a second while tagging or while it may start.
  $effect(() => { app.tracks; void poll(); });
  $effect(() => {
    if (!rg?.running && !app.settings.writeTags) return;
    const timer = setInterval(poll, 1000);
    return () => clearInterval(timer);
  });
  const pickSave = (v: "app" | "files") => {
    if (v === "app") { app.settings.writeTags = false; return; }
    if (app.settings.writeTags) return;
    nav.confirm = {
      title: "Save measured gains in files",
      message: `rsgain will write tags into the ${plural(rg?.untagged ?? 0, "music file")} that have none, now and for songs added later. Files that already have a gain are not touched.`,
      label: "Write tags",
      run: () => { app.settings.writeTags = true; },
    };
  };
</script>
<div class="col">
  <div>
    <div class="hd"><span class="sec-title">Scanning</span><button class="btn primary" disabled={busy} onclick={pick}><Icon name="circle-plus" size={14} />Add Folders</button></div>
    <div class="sec-sub">Folders that are searched for music.</div>
  </div>
  <div class="rows">
    {#each app.folders as f (f.id)}
      <div class="row"><Icon name="folder-search" /><span class="ellipsis">{f.path}</span><button class="btn minimal" onclick={() => remove(f.id, f.path)} use:tip={"Remove"}><Icon name="trash" size={14} /></button></div>
    {:else}<div class="row none">No folders yet.</div>{/each}
  </div>
  <form class="typed" onsubmit={(e) => { e.preventDefault(); if (path.trim()) void add(); }}>
    <input class="input" bind:value={path} placeholder="Or type a path, such as D:\Music" aria-label="Folder path" /><button class="btn" disabled={!path.trim()}>Add</button>
  </form>
  <div class="lab">
    <div class="t">Scan again<small>{s.running ? `Scanning ${s.done} / ${s.total || "?"}` : s.error ? s.error : `${plural(app.tracks.length, "track")} in the library.`}</small></div>
    <button class="btn" onclick={() => api.scan().catch(report)} disabled={s.running || !app.folders.length}><Icon name="refresh" size={14} />Rescan</button>
  </div>
  {#if rg}
    <div class="lab">
      <div class="t">Save measured gains<small>{!rg.available ? "Needs rsgain: put it on your PATH or next to the app." : rg.running ? `Tagging ${rg.done} / ${rg.total}` : app.settings.writeTags ? `${plural(rg.untagged, "song")} without a tag.` : `Songs without a tag are measured by the app and the gain is kept in its library. ${plural(rg.untagged, "song")} without a tag.`}</small></div>
      <Seg label="Save measured gains" value={app.settings.writeTags ? "files" : "app"} options={[{ id: "app", label: "App only" }, { id: "files", label: "App and files" }]} onpick={pickSave} />
    </div>
    {#if rg.failed.length}
      <div class="sec-sub">{plural(rg.failed.length, "file")} left unchanged:</div>
      <ul class="failed">{#each rg.failed.slice(0, 20) as f}<li>{f}</li>{/each}</ul>
    {/if}
  {/if}
</div>
<style>
  .failed { margin: 0; padding-left: 18px; font-size: 12px; color: var(--text2); overflow-wrap: anywhere; user-select: text; }
  .col { display: flex; flex-direction: column; gap: 12px; }
  .hd { display: flex; align-items: center; justify-content: space-between; }
  .row { display: flex; align-items: center; gap: 8px; min-height: 42px; padding: 6px 8px 6px 12px; font-size: 14px; border: 1px solid var(--border); background: var(--bg2); }
  .row + .row { border-top: 0; }
  .row:first-child { border-radius: 6px 6px 0 0; } .row:last-child { border-radius: 0 0 6px 6px; } .row:only-child { border-radius: 6px; }
  .row > :global(.icon) { color: var(--text2); }
  .row .ellipsis { flex: 1; }
  .none { color: var(--text2); }
  .typed { display: flex; gap: 8px; }
</style>
