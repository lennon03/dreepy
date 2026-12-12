<script lang="ts">
  import { api, app } from "../core";
  import type { ReplayGainMode } from "../../shared/types";
  import Icon from "./Icon.svelte";
  import PageHeader from "./PageHeader.svelte";
  import { nav } from "./nav.svelte";

  let path = $state("");
  let busy = $state(false);
  const fail = (e: unknown) => (app.error = (e as Error).message ?? String(e));
  async function pick() { busy = true; try { await api.pickFolder(); } catch (e) { fail(e); } busy = false; }
  async function add() {
    const p = path.trim();
    if (!p) return;
    try { await api.addFolder(p); path = ""; } catch (e) { fail(e); }
  }
  function remove(id: number, p: string) {
    nav.dialog = { kind: "confirm", title: "Remove folder", message: `Remove "${p}" from the library? Your files are not deleted.`, confirmLabel: "Remove", danger: true,
      onok: () => { api.removeFolder(id).catch(fail); } };
  }
  const num = (set: (v: number) => void) => (e: Event) => { const v = (e.currentTarget as HTMLInputElement).valueAsNumber; if (Number.isFinite(v)) set(v); };
  const s = $derived(app.settings);
  const pct = $derived(app.scan.total ? Math.round((app.scan.done / app.scan.total) * 100) : 0);
</script>
<PageHeader title="Settings" />
<div class="body">
  <section>
    <h3>Music folders</h3>
    {#each app.folders as f (f.id)}
      <div class="folder"><Icon name="folder" /><span class="ellipsis grow">{f.path}</span><button class="icon-btn" onclick={() => remove(f.id, f.path)} aria-label="Remove folder"><Icon name="trash" size={16} /></button></div>
    {:else}<p class="muted">No folders yet.</p>{/each}
    <div class="addrow">
      <button class="btn primary" disabled={busy} onclick={pick}><Icon name="plus" size={14} /> Choose folder...</button>
      <form class="typed" onsubmit={(e) => { e.preventDefault(); add(); }}><input class="input" bind:value={path} placeholder="Or type a path, e.g. D:\Music" /><button class="btn" type="submit" disabled={!path.trim()}>Add</button></form>
    </div>
    <div class="addrow">
      <button class="btn" onclick={() => api.scan().catch(fail)} disabled={app.scan.running || !app.folders.length}><Icon name="refresh" size={14} /> Rescan</button>
      {#if app.scan.running}
        <div class="prog"><div style="width:{pct}%"></div></div><span class="muted">{app.scan.done} / {app.scan.total || "?"}</span>
      {:else if app.scan.error}<span class="err">{app.scan.error}</span>
      {:else}<span class="muted">{app.tracks.length} tracks</span>{/if}
    </div>
  </section>
  <section>
    <h3>ReplayGain</h3>
    <label>Mode
      <select class="input sel" value={s.replayGainMode} onchange={(e) => (app.settings.replayGainMode = e.currentTarget.value as ReplayGainMode)}>
        <option value="off">Off</option><option value="track">Track</option><option value="album">Album</option>
      </select></label>
    <label>Preamp (dB)<input class="input n" type="number" step="0.5" min="-20" max="20" value={s.preampDb} oninput={num((v) => (app.settings.preampDb = v))} /></label>
    <label>Untagged loudness (dB)<input class="input n" type="number" step="0.5" min="-40" max="0" value={s.untaggedLoudnessDb} oninput={num((v) => (app.settings.untaggedLoudnessDb = v))} /></label>
    <label>Untagged gain (dB)<input class="input n" type="number" step="0.5" min="-20" max="20" value={s.untaggedGainDb} oninput={num((v) => (app.settings.untaggedGainDb = v))} /></label>
    <p class="muted">Gains are read from file tags only. Songs without a tag are assumed to be at the untagged loudness and get the untagged gain.</p>
  </section>
</div>
<style>
  .body { flex: 1; min-height: 0; overflow-y: auto; padding: 16px; display: flex; flex-direction: column; gap: 28px; max-width: 760px; }
  section { display: flex; flex-direction: column; gap: 10px; }
  h3 { font-size: 16px; }
  .folder { display: flex; align-items: center; gap: 10px; padding: 4px 8px 4px 12px; background: var(--bg-secondary); border-radius: 6px; }
  .grow { flex: 1; }
  .addrow { display: flex; gap: 10px; align-items: center; }
  .typed { display: flex; gap: 8px; flex: 1; }
  .prog { width: 200px; height: 6px; background: var(--slider-bg); border-radius: 3px; overflow: hidden; }
  .prog div { height: 100%; background: var(--slider-fg); transition: width .2s; }
  label { display: flex; align-items: center; justify-content: space-between; gap: 12px; max-width: 420px; }
  .n { width: 110px; } .sel { width: 140px; }
  .err { color: var(--error); } p { margin: 0; }
</style>
