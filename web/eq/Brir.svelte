<script lang="ts">
  // Stereo convolution with a BRIR WAV: 4 channels (L>L, L>R, R>L, R>R) or 2 (L>L, R>R). After the equalizer, before the output.
  import { brir, chooseBrir, removeBrir, setBrir } from "../core/brir.svelte";
  import { computerConv, convolvesComputer, removeFromComputer, resend } from "../core/convolution.svelte";
  import { app } from "../core";
  import { globalMode } from "../core/global.svelte";
  import { report } from "../player/actions";
  import Switch from "../player/ui/Switch.svelte";

  let input: HTMLInputElement;
  const st = $derived(globalMode.status);
  const allOff = $derived(!app.settings.eqEnabled);
  const where = $derived(allOff ? "Off while all effects are off"
    : !st?.enabled || !st.active ? "In the player, for stereo songs"
    : !st.convolution ? "In the player only: update the helper to have it on the whole computer"
    : computerConv.sending ? "Sending the file to the helper…"
    : convolvesComputer() ? "On the whole computer" : "On the whole computer when switched on");
  const problem = $derived(brir.enabled && st?.active ? computerConv.error ?? st.convolution?.problem ?? null : null);
  const run = (p: Promise<unknown>) => void p.catch(report);
  const pick = (e: Event) => {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    (e.currentTarget as HTMLInputElement).value = "";
    if (f) run(chooseBrir(f));
  };
</script>
<div class="set-card">
  <div class="lab set-row">
    <div class="t">Impulse response (BRIR)<small>{brir.name ?? "No file loaded. Use a WAV with 4 channels: L to L, L to R, R to L, R to R."}</small></div>
    {#if brir.name}<button class="btn" onclick={() => run(removeBrir().then(removeFromComputer))}>Remove</button>{/if}
    <button class="btn" onclick={() => input.click()}>Load file</button>
    <input bind:this={input} type="file" accept=".wav,audio/wav,audio/x-wav" hidden onchange={pick} />
  </div>
  <div class="lab set-row">
    <div class="t">Convolution<small>{where}</small></div>
    <Switch label="Convolution on" checked={brir.enabled} disabled={!brir.name || allOff} onchange={(v) => run(setBrir({ enabled: v }))} />
  </div>
  {#if problem}<div class="lab set-row"><div class="t err" role="alert">{problem}</div>{#if computerConv.error}<button class="btn" onclick={resend}>Try again</button>{/if}</div>{/if}
</div>

<style>
  .err { color: var(--error); }
</style>
