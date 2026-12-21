<script lang="ts">
  // settings/library.rs
  import type { ReplayGainStatus } from "../../shared/types";
  import { api, app, chooseSpatial, player, spatialUi } from "../core";
  import { RENDER_NAMES, SPATIAL_MODES, cleanSpatialMode, hrtfOf } from "../../shared/spatial/config";
  import { canKeepFolders } from "../core/web/files";
  import { report } from "./actions";
  import { nav, plural } from "./nav.svelte";
  import Icon from "./ui/Icon.svelte";
  import Seg from "./ui/Seg.svelte";
  import { tip } from "./ui/tip.svelte";
  const again = "Songs are measured again for the new setting, in the background.";
  const spatialNote = (m: ReturnType<typeof cleanSpatialMode>) => {
    const id = hrtfOf(m);
    if (!id) return again;
    const size = id === "dreepy" ? "2.8 MB" : "about 14 MB";
    return `${id === "dreepy" ? "A real measured head that most listeners find natural. " : ""}Headphones needs a one-time download of the head model (${size}). ${again}`;
  };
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
  const start = () => api.measureAll().then((r) => { rg = r; }).catch(report);
  const stop = () => api.stopMeasuring().then((r) => { rg = r; }).catch(report);
</script>
<section class="set-sec">
  <div class="set-sec-hd"><h3 class="sec-title">Scanning</h3><span class="end"><button class="btn" disabled={busy} onclick={pickFiles}><Icon name="music" size={14} />Add Songs</button><button class="btn primary" disabled={busy} onclick={pick}><Icon name="circle-plus" size={14} />Add Folders</button></span></div>
  <p class="sec-sub">Folders and songs picked in this browser. They stay on this device and are never uploaded.{canKeepFolders ? "" : " This browser forgets them when the page reloads: pick the same folder again to play it."}</p>
  <div class="set-card">
    {#each app.folders as f (f.id)}
      <div class="set-row folder"><Icon name="folder-search" /><span class="ellipsis">{f.path}</span><button class="btn minimal" onclick={() => remove(f.id, f.path)} use:tip={"Remove"}><Icon name="trash" size={14} /></button></div>
    {:else}<div class="set-row none">No folders yet.</div>{/each}
  </div>
  <div class="set-card">
    <div class="lab set-row">
      <div class="t">Scan again<small>{s.running ? `Scanning ${s.done} / ${s.total || "?"}` : s.error ? s.error : `${plural(app.tracks.length, "track")} in the library.`}</small></div>
      <button class="btn" onclick={() => api.scan().catch(report)} disabled={s.running || !app.folders.length}><Icon name="refresh" size={14} />Rescan</button>
    </div>
    {#if rg}
      <div class="lab set-row">
        <div class="t">Measure all songs<small>{rg.running ? `Measuring ${rg.done} / ${rg.total}` : rg.missing ? `${plural(rg.missing, "song")} without a gain. Songs are otherwise measured when they are played or queued.` : "Every song has a gain."}</small></div>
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
{#if app.tracks.some((t) => t.spatial)}
  <section class="set-sec">
    <div class="set-sec-hd"><h3 class="sec-title">Spatial audio (E-AC-3 JOC)</h3></div>
    <p class="sec-sub">Songs with 3D sound (Atmos). Headphones mixes them down for two ears with a head model; stereo is a plain mix. This is experimental and works with some files only.</p>
    <div class="set-card">
      <div class="lab set-row">
        <div class="t">How they play<small>{spatialUi.busy ? `Downloading the head model… ${spatialUi.pct}%` : spatialUi.error || spatialNote(cleanSpatialMode(app.settings.spatialMode)) + (player.spatialPlay ? ` This song plays in: ${RENDER_NAMES[player.spatialPlay.render]}.` : "")}</small></div>
        <Seg label="Spatial audio" value={cleanSpatialMode(app.settings.spatialMode)} options={SPATIAL_MODES.map((id) => ({ id, label: RENDER_NAMES[id] }))} onpick={(m) => void chooseSpatial(app.settings, m)} />
      </div>
    </div>
  </section>
{/if}
<style>
  .failed { margin: 0; padding-left: 18px; font-size: 12px; color: var(--text2); overflow-wrap: anywhere; user-select: text; }
  .failed { margin-top: 8px; }
  .set-row { gap: 8px; }
  .folder { padding-right: 8px; } /* the trash button's own padding makes up the 16 */
  .folder > :global(.icon) { flex: none; color: var(--text2); }
  .folder .ellipsis { flex: 1; }
  .none { color: var(--text2); }
</style>
