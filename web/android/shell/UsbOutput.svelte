<script lang="ts">
  // USB DAC output (usb/usb.svelte.ts): the switch behind a loud-volume warning, the DAC, what the song gets and why, and the figures
  // to read out when something is wrong. It says "bit-perfect mixer" only when Android has confirmed it, "direct" through our own driver
  // only with the DAC's word for the rate.
  import { untrack } from "svelte";
  import Switch from "../../player/ui/Switch.svelte";
  import { enter } from "../../motion";
  import { player } from "../../core";
  import { khz } from "../usb/format";
  import { bitPerfect, exact } from "../usb/pure";
  import { allowUsb, refreshDevices, refreshStatus, setDac, setDacVolume, setFollow, setPure, setRoute, setUsb, usb, type Route } from "../usb/usb.svelte";

  /** What waits for the warning to be confirmed: the switch, a change of route, or Pure. */
  let asking = $state<"on" | "pure" | Route | null>(null);
  let details = $state(false);

  $effect(() => {
    untrack(() => void refreshDevices());
    const t = setInterval(() => void refreshStatus(), 1000);
    return () => clearInterval(t);
  });

  const list = $derived(usb.list);
  const ROUTES: [Route, string][] = [["auto", "Automatic"], ["mixer", "Android's bit-perfect mixer"], ["usb", "Dreepy's USB driver"]];
  // why it cannot be switched on here at all
  const problem = $derived(!list ? "Not available here" : list.problem ?? (list.devices.length ? null : "No USB DAC is connected"));
  const s = $derived(usb.status);
  const now = $derived.by(() => {
    if (!usb.on) return null;
    if (usb.active && s?.rate) {
      const what = `${khz(s.rate)}, ${s.bits}-bit to ${s.device}`;
      // what happens to the samples on the way
      const chain = player.pure ? "Pure: none of Dreepy's processing applies." : "Dreepy's equalizer, loudness and volume still apply.";
      if (s.route === "usb") {
        const own = `${what}, through Dreepy's own USB driver: Android's mixer and volume are not in the way. ${chain}`;
        return s.confirmed
          ? { short: "Direct to DAC", long: `${own} The DAC reported ${khz(s.rate)} and is taking the sound.` }
          : { short: "Sent to the DAC", long: `${own} ${s.rateRead ? "Nothing has gone out yet: play a song." : "The DAC has not reported its rate back."}` };
      }
      return s.bitPerfect
        ? { short: "Direct to DAC", long: `${what}. Android confirmed its bit-perfect mixer: no resampling, mixing or Android volume. ${chain}` }
        : { short: "Sent to the DAC", long: `${what}. Android has not confirmed the bit-perfect mixer yet: play a song.` };
    }
    return usb.note ? { short: "Playing the normal way", long: usb.note } : { short: "Waiting", long: "Applies to the next song you play." };
  });
  const LIMITS = "A 32-bit integer file is carried with 24-bit precision, Opus is always decoded at 48 kHz, and Atmos plays as a processed render.";
  /** What Pure does to the song at hand, and only as far as that is true. */
  const pureNow = $derived.by(() => {
    if (!usb.active) return "Applies only while the sound goes to the DAC. Right now songs are processed as usual.";
    if (!player.pure) return "Not for this song: an Atmos render plays processed.";
    const skipped = "On: equalizer, boost, ReplayGain, preamp, loudness, volume limit, player volume and spatial sound are skipped.";
    if (s?.sourceBits === 32) return `${skipped} This 32-bit integer file is carried with 24-bit precision: not bit-perfect.`;
    if (!s?.sourceBits) return `${skipped} This file has no integer samples of its own, so there is nothing to keep bit for bit.`;
    if (!exact(s, usb.contextRate)) return `${skipped} This file's samples are not kept exactly.`;
    return bitPerfect(s, usb.contextRate)
      ? `${skipped} The file's ${s.sourceBits}-bit samples reach the DAC unchanged (bit-perfect).`
      : `${skipped} The file's ${s.sourceBits}-bit samples leave unchanged; the route to the DAC is not confirmed yet.`;
  });
  const offered = $derived(list?.devices.map((d) => `${d.name}: ${d.formats.length ? d.formats.map((f) => `${f.rate}/${f.bits}`).join(" ") : "no bit-perfect format"}`).join("\n") ?? "");
  const figures = $derived([
    `Android API ${list?.sdk ?? "?"}`,
    `route chosen: ${usb.route}, Pure: ${usb.pure ? (player.pure ? "on" : "waiting") : "off"}`,
    `route: ${!s?.open ? "none" : s.route === "usb" ? "Dreepy's USB driver" : "Android's bit-perfect mixer"}`,
    `own driver: ${list?.driver ?? "available"}`,
    offered || "no USB DAC",
    `open: ${s?.open ? `${s.rate} Hz, ${s.bits}-bit (file ${s.sourceBits || "-"}), track ${s.trackRate} Hz encoding ${s.trackEncoding}` : "no"}`,
    s?.route === "usb"
      ? `rate reported by the DAC: ${s.rateRead ? "yes" : "no"}, transfers: ${s.transfers}, errors: ${s.errors}${s.feedback ? `, DAC asks ${s.feedback} Hz` : ""}\nDAC volume: ${s.volume ? `${s.volume.db} dB (${s.volume.min} to ${s.volume.max})` : "no control"}`
      : `accepted by Android: ${s?.accepted ?? "-"}\nrouted to: ${s?.routed || "-"}`,
    `underruns: ${s?.underruns ?? "-"}, ran empty: ${s?.starved ?? "-"}, dropped: ${s?.dropped ?? "-"}`,
    `sent: ${s?.written ?? "-"} frames, waiting: ${s?.queued ?? "-"}`,
    `page: ${usb.contextRate || "-"} Hz, ${usb.silentSink ? "no output of its own" : "silent output"}`,
    `note: ${usb.note ?? "-"}`,
    ...(s?.report ? [s.report] : []),
  ].join("\n"));

  function flip(on: boolean) {
    asking = on ? "on" : null;
    if (!on) setUsb(false);
  }
  function pick(select: HTMLSelectElement) {
    const route = select.value as Route;
    select.value = usb.route; // it moves once confirmed
    asking = route === usb.route ? null : route;
  }
  function flipPure(on: boolean) {
    asking = on ? "pure" : null;
    if (!on) void setPure(false);
  }
  function confirm() {
    const what = asking;
    asking = null;
    if (what === "on") setUsb(true);
    else if (what === "pure") void setPure(true);
    else if (what) void setRoute(what);
  }
</script>

<div class="set-card usb">
  <div class="lab set-row">
    <div class="t">USB DAC output<small>{!usb.on && problem ? problem : "Send the sound to the DAC without Android resampling, mixing or turning it down"}</small></div>
    <span class:off={!usb.on && !!problem} inert={!usb.on && !!problem}><Switch label="USB DAC output" checked={usb.on || asking === "on"} onchange={flip} /></span>
  </div>
  {#snippet ask(go: string)}
    <div class="btns"><button class="btn primary press" onclick={confirm}>{go}</button><button class="btn press" onclick={() => (asking = null)}>Cancel</button></div>
  {/snippet}
  {#snippet loudWarning(go: string)}
    <div class="set-row warn" role="alert" use:enter>
      <p><b>Turn your DAC or amplifier down first.</b> The phone's volume does nothing to this output, so songs can be far louder than you are used to. With Android's bit-perfect mixer, the volume keys do nothing either: set the volume on the DAC. Where Android cannot do it, Dreepy drives the DAC itself: the volume keys then move the DAC's own volume, which starts at -20 dB. <b>A DAC without a volume control of its own plays at full level.</b> A song that is playing will pause.</p>
      {@render ask(go)}
    </div>
  {/snippet}
  {#if asking === "on"}{@render loudWarning("Turn on")}{/if}
  {#if usb.on}
    <div class="lab set-row">
      <div class="t">DAC<small>A chosen DAC is never replaced by another one</small></div>
      <select class="input" aria-label="DAC" value={usb.device ?? ""} onchange={(e) => setDac(e.currentTarget.value || null)}>
        <option value="">Whichever is connected</option>
        {#each list?.devices ?? [] as d (d.name)}<option value={d.name}>{d.name}</option>{/each}
        {#if usb.device && !list?.devices.some((d) => d.name === usb.device)}<option value={usb.device}>{usb.device} (not connected)</option>{/if}
      </select>
    </div>
    <div class="lab set-row">
      <div class="t">Route<small>A chosen route that cannot be used plays the normal way</small></div>
      <select class="input" aria-label="Route" value={usb.route} onchange={(e) => pick(e.currentTarget)}>
        {#each ROUTES as [value, label] (value)}<option {value}>{label}</option>{/each}
      </select>
    </div>
    {#if asking === "auto" || asking === "mixer" || asking === "usb"}{@render loudWarning("Change route")}{/if}
    <div class="lab set-row">
      <div class="t">Pure<small>Send the file's samples to the DAC with none of Dreepy's processing</small></div>
      <Switch label="Pure" checked={usb.pure || asking === "pure"} onchange={flipPure} />
    </div>
    {#if asking === "pure"}
      <div class="set-row warn" role="alert" use:enter>
        <p><b>Turn your DAC or amplifier down first.</b> Songs are no longer matched in loudness, and Dreepy cannot turn anything down: no equalizer, boost, ReplayGain, volume limit or player volume. {LIMITS} A song that is playing will pause.</p>
        {@render ask("Turn on Pure")}
      </div>
    {:else if usb.pure}
      <div class="lab set-row pure" role="status"><div class="t">{player.pure ? "Pure is on" : "Pure is waiting"}<small>{pureNow} {LIMITS}</small></div></div>
    {/if}
    {#if now}<div class="lab set-row" role="status"><div class="t">{now.short}<small>{now.long}</small></div></div>{/if}
    {#if usb.needsPermission}<div class="set-row"><button class="btn primary press" onclick={allowUsb}>Allow USB access</button></div>{/if}
    {#if usb.active && s?.route === "usb" && s.volume}
      <div class="lab set-row vol">
        <div class="t">DAC volume<small>{s.volume.db.toFixed(0)} dB. The volume keys move it too</small></div>
        <input type="range" aria-label="DAC volume" min={s.volume.min} max={s.volume.max} step="1" value={s.volume.db} oninput={(e) => void setDacVolume(+e.currentTarget.value)} />
      </div>
      <div class="lab set-row">
        <div class="t">Follow DAC volume <em>Experimental</em><small>The loudness boost takes the DAC's dB as your volume. Some DACs don't change by the dB they report</small></div>
        <Switch label="Follow DAC volume" checked={usb.follow} onchange={setFollow} />
      </div>
    {:else if usb.active && s?.route === "usb"}
      <div class="lab set-row warn" role="alert"><p><b>This DAC has no volume control: it plays at full level.</b> Turn down the amplifier or headphones.</p></div>
    {:else}
      <div class="lab set-row"><div class="t">Volume<small>Set it on the DAC or amplifier</small></div></div>
    {/if}
  {/if}
  <button class="set-row more press" aria-expanded={details} onclick={() => (details = !details)}>Diagnostics</button>
  {#if details}<pre use:enter>{figures}</pre>{/if}
</div>

<style>
  .usb > :global(* + *) { border-top: 1px solid var(--line); }
  .off { opacity: .4; }
  .warn { flex-direction: column; align-items: stretch; gap: 12px; }
  .warn p { font-size: 13px; line-height: 18px; color: var(--text2); }
  .warn b { color: var(--text); }
  .btns { display: flex; gap: 8px; }
  .usb .pure .t { color: var(--accent); }
  .pure small { color: var(--text2); }
  .input { max-width: 180px; }
  .vol input { width: 160px; }
  em { margin-left: 4px; padding: 1px 6px; border: 1px solid var(--line); border-radius: 8px; font-size: 11px; font-style: normal; color: var(--text2); }
  .more { width: 100%; font-size: 13px; color: var(--text2); text-align: left; }
  pre { margin: 0; padding: 10px 14px; font-size: 11px; line-height: 16px; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; color: var(--text2); }
</style>
