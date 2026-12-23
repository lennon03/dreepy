<script lang="ts">
  // Web only: a note of the system and DAC / amp volume the setup was made at. The browser cannot read them,
  // so the user writes them down here to set them back the same way. Kept in this browser only.
  import { features } from "../core/platform";
  const KEY = "dreepy.volumeReminder";
  const load = (): { os: string; amp: string } => { try { return { os: "", amp: "", ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return { os: "", amp: "" }; } };
  let note = $state(load());
  $effect(() => localStorage.setItem(KEY, JSON.stringify(note)));
</script>

<div class="lab set-row"><div class="t">{features.volumeLabel}<small>Reminder only: what your {features.volumeName} was when you set this up.</small></div>
  <input class="input" aria-label="{features.volumeLabel} reminder" placeholder="e.g. 40%" bind:value={note.os} /></div>
<div class="lab set-row"><div class="t">DAC / amp volume<small>Reminder only: your DAC or amp volume or gain setting.</small></div>
  <input class="input" aria-label="DAC or amp volume reminder" placeholder="e.g. 100%, high gain" bind:value={note.amp} /></div>

<style>
  .input { max-width: 220px; }
</style>
