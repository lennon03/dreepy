<script lang="ts">
  // Under Headphones & volume (core/host.ts volumeSettings): follow the phone's volume or not. The web's switch is on Where it works,
  // which the app does not have; its volume limit needs a system volume that can be set.
  import { app } from "../../core";
  import { modeState } from "../../core/mode.svelte";
  import { setFollow } from "../../core/places.svelte";
  import Switch from "../../player/ui/Switch.svelte";
  import NumInput from "../../eq/NumInput.svelte";
  import { usb } from "../usb/usb.svelte";
  import UsbOutput from "./UsbOutput.svelte";

  const vol = $derived(app.windowsVolume);
  const state = $derived(usb.active ? "Not used while the sound goes to the USB DAC" : !modeState.follow ? "Off. The boost follows Dreepy's own slider"
    : vol.available ? `Now ${Math.round(vol.scalar * 100)}%${vol.muted ? ", muted" : ""}` : "It cannot be read now");
</script>

<div class="set-card">
  <div class="lab set-row"><div class="t">Follow the phone volume<small>{state}</small></div>
    <Switch label="Follow the phone volume" checked={modeState.follow} onchange={setFollow} /></div>
  {#if modeState.follow}
    <div class="lab set-row"><div class="t">Volume limit<small>{app.settings.volumeWarnPercent >= 100 ? "100%: no limit" : "With the phone louder than this, the sound is cut"}</small></div>
      <div class="num"><NumInput value={app.settings.volumeWarnPercent} min={1} max={100} step={1} decimals={0} onchange={(v) => (app.settings.volumeWarnPercent = v)} title="Volume limit, %" /><span class="muted">%</span></div></div>
  {/if}
</div>
<UsbOutput />

<style>
  .set-card { margin-top: 8px; }
  .num { display: flex; align-items: center; gap: 8px; }
</style>
