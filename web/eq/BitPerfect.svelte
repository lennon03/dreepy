<script lang="ts">
  // Bit-perfect playback (Advanced, with the player): the switch, the output device, and what the song gets now.
  // The helper is only asked once the person wants this: reaching localhost can make the browser ask a question.
  import type { OutputInfo } from "../../shared/output";
  import { useHelper } from "../core/helper.svelte";
  import { bit, bitLabel, outputInfo, setBitPerfect, setOutputDevice } from "../core/output.svelte";
  import Switch from "../player/ui/Switch.svelte";
  import { helperUrl } from "./globalText";

  let info = $state<OutputInfo | "none" | "old" | null>(null);
  let confirming = $state(false); // the warning is shown, and it is not on yet
  let failed = $state<string | null>(null);

  const usable = $derived(typeof info === "object" && info !== null && info.supported ? info : null);
  const problem = $derived(info === "none" ? "The helper is not running. Start it, or download it."
    : info === "old" ? "This helper is too old for bit-perfect playback."
    : info && !info.supported ? info.problem : null);
  const label = $derived(bitLabel());

  $effect(() => {
    if (!bit.on) return;
    const ask = async () => { info = await outputInfo(); };
    void ask();
    const t = setInterval(ask, 5000);
    return () => clearInterval(t);
  });

  async function flip(on: boolean) {
    failed = null;
    if (!on) { confirming = false; setBitPerfect(false); return; }
    useHelper();
    info = await outputInfo();
    confirming = !!usable;
  }
  function turnOn() { confirming = false; setBitPerfect(true); }
  async function pick(id: string) {
    failed = null;
    try { await setOutputDevice(id || null); info = await outputInfo(); }
    catch (e) { failed = (e as Error).message; }
  }
</script>

<section class="set-sec">
  <div class="set-card rows">
    <div class="lab set-row">
      <div class="t">Bit-perfect playback<small>The helper plays the song straight to your DAC, in exclusive mode, with nothing changed</small></div>
      <Switch label="Bit-perfect playback" checked={bit.on} onchange={flip} />
    </div>
    {#if confirming}
      <div class="set-row warn" role="alert">
        <p><b>Turn your DAC or amplifier down first.</b> Songs play at full level: much louder than you may be used to. Your computer's volume may not apply, and Dreepy's volume, volume limit, boost, equalizer and room file do not. Equalizer APO is skipped, and other apps cannot use the device while Dreepy has it.</p>
        <div class="btns"><button class="btn primary" onclick={turnOn}>Turn on</button><button class="btn" onclick={() => (confirming = false)}>Cancel</button></div>
      </div>
    {/if}
    {#if problem}<div class="lab set-row"><div class="t bad" role="alert">{problem}</div>
      {#if info === "none" || info === "old"}<a class="btn" href={helperUrl} rel="noopener">Download</a>{/if}</div>{/if}
    {#if bit.on && usable}
      <div class="lab set-row">
        <div class="t">Output device<small>A device that is gone is never replaced by another one</small></div>
        <select class="input" aria-label="Output device" value={usable.device ?? ""} onchange={(e) => pick(e.currentTarget.value)}><button><selectedcontent></selectedcontent></button>
          <option value="">System default</option>
          {#each usable.devices as d (d.id)}<option value={d.id}>{d.name}</option>{/each}
          {#if usable.device && !usable.devices.some((d) => d.id === usable.device)}<option value={usable.device}>Not connected</option>{/if}
        </select>
      </div>
    {/if}
    {#if label}<div class="lab set-row"><div class="t">{label.short}<small>{label.long}</small></div></div>{/if}
    {#if failed}<div class="set-row"><p class="bad" role="alert">{failed}</p></div>{/if}
  </div>
</section>

<style>
  .rows > :global(* + *) { border-top: 1px solid var(--line); }
  a.btn { text-decoration: none; }
  .warn { flex-direction: column; align-items: stretch; gap: 12px; }
  .warn p, .bad { font-size: 13px; line-height: 18px; color: var(--text2); }
  .warn b { color: var(--text); }
  .btns { display: flex; gap: 8px; }
</style>
