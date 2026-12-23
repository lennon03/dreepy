<script lang="ts">
  // Advanced, with the player: who plays to the device (Off, Direct to DAC, Bit-perfect), the device, and what the song gets now.
  // The helper is only asked once the person wants this: reaching localhost can make the browser ask a question.
  import type { OutputMode } from "../../shared/direct";
  import type { OutputInfo } from "../../shared/output";
  import { player } from "../core";
  import { direct, directProblem, directUnsupported } from "../core/direct.svelte";
  import { useHelper } from "../core/helper.svelte";
  import { bit, bitLabel, outputInfo, outputMode, setOutputDevice } from "../core/output.svelte";
  import Seg from "../player/ui/Seg.svelte";
  import { helperUrl } from "./globalText";

  const MODES: { id: OutputMode; label: string }[] = [{ id: "off", label: "Off" }, { id: "direct", label: "Direct to DAC" }, { id: "exact", label: "Bit-perfect" }];
  const ABOUT: Record<OutputMode, string> = {
    off: "Your computer's mixer plays the sound",
    direct: "Past the system mixer, with your equalizer, boost, spatial audio and volume",
    exact: "The song file untouched: no effects, no volume, no Atmos",
  };

  let info = $state<OutputInfo | "none" | "old" | null>(null);
  let confirming = $state<"direct" | "exact" | null>(null); // the warning is shown, and it is not on yet
  let refused = $state<string | null>(null); // why the mode just asked for cannot be had
  let failed = $state<string | null>(null);

  const mode = $derived(outputMode());
  const usable = $derived(typeof info === "object" && info !== null && info.supported ? info : null);
  const problemOf = (m: OutputMode, i: OutputInfo | "none" | "old") => m === "direct" ? directUnsupported() ?? directProblem(i)
    : i === "none" ? "The helper is not running. Start it, or download it."
    : i === "old" ? "This helper is too old for bit-perfect playback."
    : !i.supported ? i.problem : null;
  const problem = $derived(refused ?? (mode !== "off" && info ? problemOf(mode, info) : null));
  const label = $derived(bitLabel());
  const s = $derived(mode === "direct" ? direct.status : null);
  const now = $derived(s?.output ? `${s.output.rate / 1000} kHz, ${s.output.bits}-bit${s.output.float ? " float" : ""}${s.device ? `, ${s.device}` : ""}${direct.delaySec ? `. Delay ${Math.round(direct.delaySec * 1000)} ms` : ""}${direct.volume ? `. Volume by ${direct.volume.by === "dac" ? "the DAC" : "Dreepy"}` : ""}` : null);

  $effect(() => {
    if (mode === "off") return;
    const ask = async () => { info = await outputInfo(); };
    void ask();
    const t = setInterval(ask, 5000);
    return () => clearInterval(t);
  });

  async function pickMode(next: OutputMode) {
    failed = refused = null;
    confirming = null;
    if (next === mode) return;
    if (next === "off") return void player.chooseOutput("off");
    useHelper();
    info = await outputInfo();
    refused = problemOf(next, info);
    if (!refused) confirming = next;
  }
  function turnOn() {
    const next = confirming!;
    confirming = null;
    void player.chooseOutput(next);
  }
  async function pick(id: string) {
    failed = null;
    try { await setOutputDevice(id || null); info = await outputInfo(); }
    catch (e) { failed = (e as Error).message; }
  }
</script>

<section class="set-sec">
  <div class="set-card rows">
    <div class="lab set-row mode">
      <div class="t">Output<small>{ABOUT[confirming ?? mode]}</small></div>
      <div class="pick"><Seg label="Output" value={confirming ?? mode} options={MODES} onpick={pickMode} /></div>
    </div>
    {#if confirming}
      <div class="set-row warn" role="alert">
        {#if confirming === "direct"}
          <p><b>Turn your DAC or amplifier down first.</b> Your computer's volume keeps working: your DAC applies it if it has a volume control of its own, else Dreepy does. A lower level for the browser in the volume mixer is not counted. Other apps cannot use the device while Dreepy plays.</p>
        {:else}
          <p><b>Turn your DAC or amplifier down first.</b> Songs play at full level: much louder than you may be used to. Your computer's volume may not apply, and Dreepy's volume, volume limit, boost, equalizer and room file do not. Equalizer APO is skipped, and other apps cannot use the device while Dreepy has it.</p>
        {/if}
        <div class="btns"><button class="btn primary" onclick={turnOn}>Turn on</button><button class="btn" onclick={() => (confirming = null)}>Cancel</button></div>
      </div>
    {/if}
    {#if problem}<div class="lab set-row"><div class="t bad" role="alert">{problem}</div>
      {#if info === "none" || info === "old" || (info && info.supported && !(info.live && (info.liveVolume || mode !== "direct")))}<a class="btn" href={helperUrl} rel="noopener">Download</a>{/if}</div>{/if}
    {#if mode !== "off" && usable}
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
    {#if now}<div class="lab set-row"><div class="t">Direct<small>{now}</small></div></div>{/if}
    {#if direct.volume?.quiet}<div class="set-row"><p class="bad" role="status">Playing quietly: this device's volume could not be checked.</p></div>{/if}
    {#if mode === "direct" && direct.error}<div class="set-row"><p class="bad" role="alert">{direct.error}</p></div>{/if}
    {#if failed}<div class="set-row"><p class="bad" role="alert">{failed}</p></div>{/if}
  </div>
</section>

<style>
  .rows > :global(* + *) { border-top: 1px solid var(--line); }
  a.btn { text-decoration: none; }
  .mode { flex-wrap: wrap; }
  .pick { width: 300px; max-width: 100%; }
  .warn { flex-direction: column; align-items: stretch; gap: 12px; }
  .warn p, .bad { font-size: 13px; line-height: 18px; color: var(--text2); }
  .warn b { color: var(--text); }
  .btns { display: flex; gap: 8px; }
</style>
