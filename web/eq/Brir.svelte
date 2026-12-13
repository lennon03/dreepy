<script lang="ts">
  // Stereo convolution with a BRIR WAV: 4 channels (L>L, L>R, R>L, R>R) or 2 (L>L, R>R). After the equalizer, before the output.
  import { brir, chooseBrir, removeBrir, setBrir } from "../core/brir.svelte";
  import { report } from "../player/actions";
  import Switch from "../player/ui/Switch.svelte";
  import NumInput from "./NumInput.svelte";

  let input: HTMLInputElement;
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
    {#if brir.name}<button class="btn" onclick={() => run(removeBrir())}>Remove</button>{/if}
    <button class="btn" onclick={() => input.click()}>Load file</button>
    <input bind:this={input} type="file" accept=".wav,audio/wav,audio/x-wav" hidden onchange={pick} />
  </div>
  <div class="lab set-row">
    <div class="t">Convolution<small>Plays the songs through the impulse response, after the equalizer.</small></div>
    <Switch label="Convolution on" checked={brir.enabled} disabled={!brir.name} onchange={(v) => run(setBrir({ enabled: v }))} />
  </div>
  <div class="lab set-row">
    <div class="t">Gain trim<small>dB, for a response that is too loud or too quiet.</small></div>
    <NumInput value={brir.gainDb} min={-24} max={24} step={0.5} decimals={1} label="Gain trim, dB" onchange={(v) => run(setBrir({ gainDb: v }))} />
  </div>
</div>
