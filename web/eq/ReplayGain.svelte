<script lang="ts">
  // ReplayGain, preamp and what is assumed for songs without a tag. Global, not part of a gear profile.
  import { app } from "../core";
  import Seg from "../player/ui/Seg.svelte";
  import NumRow from "./NumRow.svelte";
  const s = $derived(app.settings);
</script>
<div class="col">
  <div class="lab"><div class="t">ReplayGain<small>Plays songs at the same loudness.</small></div>
    <Seg label="ReplayGain" value={s.replayGainMode} options={[{ id: "off", label: "Off" }, { id: "track", label: "Track" }, { id: "album", label: "Album" }]} onpick={(v) => (s.replayGainMode = v)} /></div>
  <NumRow title="Preamp" sub="dB, added to every song, also with ReplayGain off." value={s.preampDb} min={-20} max={20} step={0.5} onchange={(v) => (s.preampDb = v)} />
  <NumRow title="Untagged loudness" sub="Loudness assumed for songs without a tag." value={s.untaggedLoudnessDb} min={-40} max={0} step={0.5} onchange={(v) => (s.untaggedLoudnessDb = v)} />
  <NumRow title="Untagged gain" sub="dB, gain for songs without a tag." value={s.untaggedGainDb} min={-20} max={20} step={0.5} onchange={(v) => (s.untaggedGainDb = v)} />
</div>
<style>
  .col { display: flex; flex-direction: column; gap: 10px; }
</style>
