<script lang="ts">
  // settings/playback.rs with labeled_slider.rs
  import { app } from "../core";
  import type { ReplayGainMode } from "../../shared/types";
  import Seg from "./ui/Seg.svelte";
  import Slider from "./ui/Slider.svelte";
  const s = $derived(app.settings);
  const db = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(1)} dB`;
</script>
{#snippet slide(title: string, sub: string, value: number, min: number, max: number, set: (v: number) => void)}
  <div class="lab">
    <div class="t">{title}<small>{sub}</small></div>
    <div class="ls">
      <div class="top"><span>{min} dB</span><b class="elev" style:left="{((value - min) / (max - min)) * 100}%">{db(value)}</b><span>{max > 0 ? "+" : ""}{max} dB</span></div>
      <Slider label={title} text={db(value)} {value} {min} {max} step={0.5} oninput={set} />
    </div>
  </div>
{/snippet}
<div class="col">
  <div><div class="sec-title">Playback</div><div class="sec-sub">Gains are read from the file tags only.</div></div>
  <div class="lab">
    <div class="t">ReplayGain<small>Plays songs at the same loudness.</small></div>
    <Seg label="ReplayGain" value={s.replayGainMode} options={[{ id: "off", label: "Off" }, { id: "track", label: "Track" }, { id: "album", label: "Album" }]} onpick={(v: ReplayGainMode) => (app.settings.replayGainMode = v)} />
  </div>
  {@render slide("Preamp", "Added to the ReplayGain of every song.", s.preampDb, -20, 20, (v) => (app.settings.preampDb = v))}
  {@render slide("Untagged gain", "Gain for songs without a ReplayGain tag.", s.untaggedGainDb, -20, 20, (v) => (app.settings.untaggedGainDb = v))}
  {@render slide("Untagged loudness", "Loudness assumed for songs without a tag.", s.untaggedLoudnessDb, -40, 0, (v) => (app.settings.untaggedLoudnessDb = v))}
</div>
<style>
  .col { display: flex; flex-direction: column; gap: 14px; }
  .ls { width: 250px; }
  .top { position: relative; display: flex; justify-content: space-between; height: 26px; font-size: 12px; line-height: 22px; color: var(--text2); }
  b { position: absolute; transform: translateX(-50%); padding: 0 6px; border-radius: 4px; font-weight: 400; line-height: 20px; color: var(--text); white-space: nowrap; box-shadow: none; }
</style>
