<script lang="ts">
  // USB DAC output (usb/usb.svelte.ts): the switch behind a loud-volume warning, the DAC, what the song gets and why, and the figures
  // to read out when something is wrong. It says "bit-perfect mixer" only when Android has confirmed it.
  import { untrack } from "svelte";
  import Switch from "../../player/ui/Switch.svelte";
  import { enter } from "../../motion";
  import { khz } from "../usb/format";
  import { refreshDevices, refreshStatus, setDac, setUsb, usb } from "../usb/usb.svelte";

  let confirming = $state(false);
  let details = $state(false);

  $effect(() => {
    untrack(() => void refreshDevices());
    const t = setInterval(() => void refreshStatus(), 1000);
    return () => clearInterval(t);
  });

  const list = $derived(usb.list);
  // why it cannot be switched on here at all
  const problem = $derived(!list ? "Not available here" : list.problem ?? (list.devices.length ? null : "No USB DAC is connected"));
  const s = $derived(usb.status);
  const now = $derived.by(() => {
    if (!usb.on) return null;
    if (usb.active && s?.rate) {
      const what = `${khz(s.rate)}, ${s.bits}-bit to ${s.device}`;
      return s.bitPerfect
        ? { short: "Direct to DAC", long: `${what}. Android confirmed its bit-perfect mixer: no resampling, mixing or Android volume. Dreepy's equalizer, gain and volume still apply.` }
        : { short: "Sent to the DAC", long: `${what}. Android has not confirmed the bit-perfect mixer yet: play a song.` };
    }
    return usb.note ? { short: "Playing the normal way", long: usb.note } : { short: "Waiting", long: "Applies to the next song you play." };
  });
  const offered = $derived(list?.devices.map((d) => `${d.name}: ${d.formats.length ? d.formats.map((f) => `${f.rate}/${f.bits}`).join(" ") : "no bit-perfect format"}`).join("\n") ?? "");
  const figures = $derived([
    `Android API ${list?.sdk ?? "?"}`,
    offered || "no USB DAC",
    `open: ${s?.open ? `${s.rate} Hz, ${s.bits}-bit (file ${s.sourceBits || "-"}), track ${s.trackRate} Hz encoding ${s.trackEncoding}` : "no"}`,
    `accepted by Android: ${s?.accepted ?? "-"}`,
    `routed to: ${s?.routed || "-"}`,
    `underruns: ${s?.underruns ?? "-"}, ran empty: ${s?.starved ?? "-"}, dropped: ${s?.dropped ?? "-"}`,
    `sent: ${s?.written ?? "-"} frames, waiting: ${s?.queued ?? "-"}`,
    `page: ${usb.contextRate || "-"} Hz, ${usb.silentSink ? "no output of its own" : "silent output"}`,
    `note: ${usb.note ?? "-"}`,
  ].join("\n"));

  function flip(on: boolean) {
    confirming = on;
    if (!on) setUsb(false);
  }
  function confirm() {
    confirming = false;
    setUsb(true);
  }
</script>

<div class="set-card usb">
  <div class="lab set-row">
    <div class="t">USB DAC output<small>{!usb.on && problem ? problem : "Send the sound to the DAC without Android resampling, mixing or turning it down"}</small></div>
    <span class:off={!usb.on && !!problem} inert={!usb.on && !!problem}><Switch label="USB DAC output" checked={usb.on || confirming} onchange={flip} /></span>
  </div>
  {#if confirming}
    <div class="set-row warn" role="alert" use:enter>
      <p><b>Turn your DAC or amplifier down first.</b> The phone's volume and volume keys do nothing to this output, so songs can be far louder than you are used to. Set the volume on the DAC. A song that is playing will pause.</p>
      <div class="btns"><button class="btn primary press" onclick={confirm}>Turn on</button><button class="btn press" onclick={() => (confirming = false)}>Cancel</button></div>
    </div>
  {/if}
  {#if usb.on}
    <div class="lab set-row">
      <div class="t">DAC<small>A chosen DAC is never replaced by another one</small></div>
      <select class="input" aria-label="DAC" value={usb.device ?? ""} onchange={(e) => setDac(e.currentTarget.value || null)}>
        <option value="">Whichever is connected</option>
        {#each list?.devices ?? [] as d (d.name)}<option value={d.name}>{d.name}</option>{/each}
        {#if usb.device && !list?.devices.some((d) => d.name === usb.device)}<option value={usb.device}>{usb.device} (not connected)</option>{/if}
      </select>
    </div>
    {#if now}<div class="lab set-row" role="status"><div class="t">{now.short}<small>{now.long}</small></div></div>{/if}
    <div class="lab set-row"><div class="t">Volume<small>Set it on the DAC or amplifier</small></div></div>
  {/if}
  <button class="set-row more press" aria-expanded={details} onclick={() => (details = !details)}>Diagnostics</button>
  {#if details}<pre use:enter>{figures}</pre>{/if}
</div>

<style>
  .usb { margin-top: 8px; }
  .usb > :global(* + *) { border-top: 1px solid var(--line); }
  .off { opacity: .4; }
  .warn { flex-direction: column; align-items: stretch; gap: 12px; }
  .warn p { font-size: 13px; line-height: 18px; color: var(--text2); }
  .warn b { color: var(--text); }
  .btns { display: flex; gap: 8px; }
  .input { max-width: 180px; }
  .more { width: 100%; font-size: 13px; color: var(--text2); text-align: left; }
  pre { margin: 0; padding: 10px 14px; font-size: 11px; line-height: 16px; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; color: var(--text2); }
</style>
