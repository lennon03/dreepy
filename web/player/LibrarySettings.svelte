<script lang="ts">
  // settings/library.rs
  import type { ReplayGainStatus } from "../../shared/types";
  import { api, app, player } from "../core";
  import { canKeepFolders } from "../core/web/files";
  import { report } from "./actions";
  import { nav, plural } from "./nav.svelte";
  import Icon from "./ui/Icon.svelte";
  import { tip } from "./ui/tip.svelte";
  import { host } from "../core/host";
  import { lastfm } from "../core/lastfm.svelte";
  import Switch from "./ui/Switch.svelte";
  import SyncPhone from "./SyncPhone.svelte";
  const Sync = host.librarySync ?? SyncPhone;
  const Report = host.libraryReport;
  if (host.lastfm) void lastfm.check();
  let busy = $state(false);
  async function pick() { busy = true; try { await api.pickFolder(); } catch (e) { report(e); } busy = false; }
  async function pickFiles() { busy = true; try { await api.pickFiles(); } catch (e) { report(e); } busy = false; }
  const remove = (id: number, p: string) => (nav.confirm = { title: "Remove folder", message: `Remove ${p} from the library? Your files are not deleted.`, label: "Remove", run: () => void api.removeFolder(id).catch(report) });
  const s = $derived(app.scan);

  // ----- Measure all songs -----
  // Songs are otherwise measured when they are played or queued (the player does that).
  let rg = $state<ReplayGainStatus | null>(null);
  const poll = () => api.replayGain().then((r) => { const was = rg?.running; rg = r; if (was && !r.running) void api.refreshTracks(); }).catch(report);
  // Read again when the library changes, and once a second while measuring.
  $effect(() => { app.tracks; void poll(); });
  $effect(() => {
    if (!rg?.running) return;
    const timer = setInterval(poll, 1000);
    return () => clearInterval(timer);
  });
  const part = $derived(Object.values(player.measured)[0]);
  const start = () => api.measureAll().then((r) => { rg = r; }).catch(report);
  const stop = () => api.stopMeasuring().then((r) => { rg = r; }).catch(report);
</script>
<section class="set-sec">
  <div class="set-sec-hd"><h3 class="sec-title">Folders</h3><span class="end"><button class="btn" disabled={busy} onclick={pickFiles}><Icon name="music" size={14} />Add Songs</button><button class="btn primary" disabled={busy} onclick={pick}><Icon name="circle-plus" size={14} />Add Folders</button></span></div>
  <p class="sec-sub">Your files stay on this device.{canKeepFolders ? "" : " This browser forgets them when the page reloads: pick the folder again."}</p>
  <div class="set-card">
    {#each app.folders as f (f.id)}
      <div class="set-row folder"><Icon name="folder-search" /><span class="ellipsis">{f.path}</span><button class="btn minimal" onclick={() => remove(f.id, f.path)} use:tip={"Remove"}><Icon name="trash" size={14} /></button></div>
    {:else}<div class="set-row none">No folders yet</div>{/each}
  </div>
  <div class="set-card">
    <div class="lab set-row">
      <div class="t">Scan again<small>{s.running ? `Scanning ${s.done} / ${s.total || "?"}` : s.error ? s.error : `${plural(app.tracks.length, "track")} in the library.`}</small></div>
      <button class="btn" onclick={() => api.scan().catch(report)} disabled={s.running || !app.folders.length}><Icon name="refresh" size={14} />Rescan</button>
    </div>
    {#if rg}
      <div class="lab set-row">
        <div class="t">Loudness of every song<small>{rg.running ? `Measuring ${Math.min(rg.done + 1, rg.total)} / ${rg.total}${part === undefined ? "" : `, ${Math.round(part * 100)}%`}` : rg.missing ? `${plural(rg.missing, "song")} not measured yet. They are when they play.` : app.tracks.length ? "All measured" : "No songs yet"}</small></div>
        {#if rg.running}<button class="btn" onclick={stop}>Stop</button>
        {:else}<button class="btn" onclick={start} disabled={!rg.missing || s.running}>Measure</button>{/if}
      </div>
      {#if rg.failed.length}
        <div class="set-block">
          <div class="sec-sub">{plural(rg.failed.length, "file")} could not be measured:</div>
          <ul class="failed">{#each rg.failed.slice(0, 20) as f}<li>{f}</li>{/each}</ul>
        </div>
      {/if}
    {/if}
  </div>
</section>
{#if Report}<Report />{/if}
<Sync />
<!-- only where the site has a key; somebody already connected keeps a way out when it is gone -->
{#if host.lastfm && (lastfm.key || (lastfm.name && lastfm.asked))}
<section class="set-sec">
  <div class="set-sec-hd"><h3 class="sec-title">Last.fm</h3></div>
  <div class="set-card">
    {#if lastfm.name}
      {@const gone = lastfm.key === null}
      {@const note = (!gone && lastfm.error) || (lastfm.waiting ? `${plural(lastfm.waiting, "play")} waiting to be sent` : "")}
      <div class="lab set-row"><div class="t">{gone ? "Connected" : "Scrobble"} as {lastfm.name}{#if note}<small>{note}</small>{/if}</div>
        <button class="btn" onclick={() => lastfm.disconnect()}>Disconnect</button>{#if !gone}<Switch label="Scrobble" checked={lastfm.on} onchange={(v) => lastfm.setOn(v)} />{/if}</div>
    {:else}
      <div class="lab set-row"><div class="t">Scrobble what you play<small>{lastfm.error || "Sends the title, artist and album of each song"}</small></div>
        <button class="btn primary" disabled={lastfm.busy} onclick={() => lastfm.connect()}>Connect</button></div>
    {/if}
  </div>
</section>
{/if}
<section class="set-sec">
  <div class="set-sec-hd"><h3 class="sec-title">Lyrics</h3></div>
  <div class="set-card">
    <div class="lab set-row"><div class="t">Look up missing lyrics online<small>Sends the title, artist, album and length to lrclib.net</small></div>
      <Switch label="Look up missing lyrics online" checked={nav.ui.lyricsWeb} onchange={(v) => (nav.ui.lyricsWeb = v)} /></div>
  </div>
</section>
<style>
  .failed { margin: 0; padding-left: 18px; font-size: 12px; color: var(--text2); overflow-wrap: anywhere; user-select: text; }
  .failed { margin-top: 8px; }
  .set-row { gap: 8px; }
  .folder { padding-right: 8px; } /* the trash button's own padding makes up the 16 */
  .folder > :global(.icon) { flex: none; color: var(--text2); }
  .folder .ellipsis { flex: 1; }
  .none { color: var(--text2); }
</style>
