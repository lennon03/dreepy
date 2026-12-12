<script lang="ts">
  import { app, player } from "../core";
  import { PLAYER_MIN_DB } from "../../shared/defaults";
  import Art from "./Art.svelte";
  import Icon from "./Icon.svelte";
  import { fmtTime, nav } from "./nav.svelte";

  const t = $derived(player.current);
  const db = $derived(app.settings.playerVolumeDb);
  const muted = $derived(db <= PLAYER_MIN_DB);
  let prevDb = -40;
  let scrub = $state<number | null>(null);
  const dur = $derived(player.durationSec || t?.durationSec || 0);
  const pos = $derived(scrub ?? player.timeSec);

  function setDb(v: number) {
    if (!Number.isFinite(v)) return;
    v = Math.min(0, Math.max(PLAYER_MIN_DB, v));
    if (v > PLAYER_MIN_DB) prevDb = v;
    app.settings.playerVolumeDb = v;
  }
  function toggleMute() {
    if (muted) setDb(prevDb);
    else { prevDb = db; app.settings.playerVolumeDb = PLAYER_MIN_DB; }
  }
  const dbText = $derived(muted ? "Muted" : `${db.toFixed(1)} dB`);
  const wv = $derived(app.windowsVolume);
  const cycleRepeat = () => (player.repeat = player.repeat === "off" ? "all" : player.repeat === "all" ? "one" : "off");
</script>
<footer class="bar">
  <div class="panel now">
    <Art id={t?.hasArt ? t.id : null} size={48} radius={6} />
    <div class="meta">
      {#if t}<span class="ellipsis title">{t.title}</span><span class="ellipsis muted">{t.artist}</span>
      {:else}<span class="muted">Nothing playing</span>{/if}
    </div>
  </div>
  <div class="panel mid">
    <div class="ctl">
      <button class="icon-btn" class:on={player.shuffle} onclick={() => (player.shuffle = !player.shuffle)} aria-label="Shuffle" title="Shuffle"><Icon name="shuffle" /></button>
      <button class="icon-btn" onclick={() => player.prev()} aria-label="Previous" disabled={!t}><Icon name="prev" /></button>
      <button class="icon-btn play" onclick={() => player.toggle()} aria-label={player.playing ? "Pause" : "Play"} disabled={!t}><Icon name={player.playing ? "pause" : "play"} size={20} /></button>
      <button class="icon-btn" onclick={() => player.next()} aria-label="Next" disabled={!t}><Icon name="next" /></button>
      <button class="icon-btn" class:on={player.repeat === "all"} class:one={player.repeat === "one"} onclick={cycleRepeat} aria-label="Repeat {player.repeat}" title="Repeat: {player.repeat}"><Icon name={player.repeat === "one" ? "repeat1" : "repeat"} /></button>
    </div>
    <div class="seek">
      <span class="tm">{fmtTime(pos)}</span>
      <input type="range" class="slider" min="0" max={dur || 1} step="0.1" value={pos} disabled={!t}
        style="--p:{dur ? (pos / dur) * 100 : 0}%"
        oninput={(e) => (scrub = +e.currentTarget.value)}
        onchange={(e) => { player.seek(+e.currentTarget.value); scrub = null; }} aria-label="Seek" />
      <span class="tm">{fmtTime(dur)}</span>
    </div>
  </div>
  <div class="panel right">
    <div class="vol">
      <button class="icon-btn" onclick={toggleMute} aria-label={muted ? "Unmute" : "Mute"} title={muted ? "Restore previous level" : "Mute"}><Icon name={muted ? "mute" : "volume"} /></button>
      <input type="range" class="slider" min={PLAYER_MIN_DB} max="0" step="0.5" value={db} style="--p:{((db - PLAYER_MIN_DB) / -PLAYER_MIN_DB) * 100}%"
        oninput={(e) => setDb(+e.currentTarget.value)} aria-label="Player volume" title="Player volume, in dB" />
      <span class="db">{dbText}</span>
    </div>
    <div class="win muted" title="Windows output volume (read only)">
      {#if wv.available}Windows {Math.round(wv.scalar * 100)}% · {wv.db.toFixed(1)} dB{wv.muted ? " · muted" : ""}{:else}Windows volume unavailable{/if}
    </div>
    <button class="icon-btn" class:on={nav.queueOpen} onclick={() => (nav.queueOpen = !nav.queueOpen)} aria-label="Queue" title="Queue"><Icon name="queue" /></button>
  </div>
</footer>
<style>
  .bar { display: grid; grid-template-columns: 280px 1fr 400px; gap: var(--gap); height: 76px; flex: none; }
  .now { display: flex; align-items: center; gap: 12px; padding: 0 14px; min-width: 0; }
  .meta { display: flex; flex-direction: column; min-width: 0; }
  .title { font-weight: 600; }
  .mid { display: flex; flex-direction: column; justify-content: center; gap: 2px; padding: 4px 16px; min-width: 0; }
  .ctl { display: flex; justify-content: center; gap: 6px; }
  .play { color: var(--text); }
  .seek { display: flex; align-items: center; gap: 10px; }
  .tm { font-variant-numeric: tabular-nums; font-size: 12px; color: var(--text-2); min-width: 40px; text-align: center; }
  .seek .slider { flex: 1; }
  .right { display: flex; align-items: center; gap: 10px; padding: 0 12px; }
  .vol { display: flex; align-items: center; gap: 6px; flex: 1; min-width: 0; }
  .vol .slider { flex: 1; min-width: 60px; }
  .db { width: 62px; font-variant-numeric: tabular-nums; font-size: 12px; text-align: right; }
  .win { font-size: 11px; width: 92px; line-height: 1.2; }
  .slider { -webkit-appearance: none; appearance: none; height: 16px; background: transparent; margin: 0; cursor: pointer; }
  .slider::-webkit-slider-runnable-track { height: 4px; border-radius: 2px; background: linear-gradient(to right, var(--slider-fg) var(--p), var(--slider-bg) var(--p)); }
  .slider::-webkit-slider-thumb { -webkit-appearance: none; width: 12px; height: 12px; border-radius: 50%; background: var(--text); margin-top: -4px; }
  .slider:disabled { opacity: .4; cursor: default; }
</style>
