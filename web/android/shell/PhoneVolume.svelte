<script lang="ts">
  // The Loudness page's "Phone" section (core/host.ts volumeSettings), where the website has its helper: follow the phone's volume or
  // not. The volume limit is in "Limit and preamp", as on the website.
  import { app } from "../../core";
  import { modeState } from "../../core/mode.svelte";
  import { setFollow } from "../../core/places.svelte";
  import Switch from "../../player/ui/Switch.svelte";
  import { usb } from "../usb/usb.svelte";

  const vol = $derived(app.windowsVolume);
  const state = $derived(usb.active ? "Not used while the sound goes to the USB DAC" : !modeState.follow ? "Off. The boost follows Dreepy's own slider"
    : vol.available ? `Now ${Math.round(vol.scalar * 100)}%${vol.muted ? ", muted" : ""}` : "It cannot be read now");
</script>

<div class="set-card">
  <div class="lab set-row"><div class="t">Follow the phone volume<small>{state}</small></div>
    <Switch label="Follow the phone volume" checked={modeState.follow} onchange={setFollow} /></div>
</div>
