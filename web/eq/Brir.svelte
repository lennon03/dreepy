<script lang="ts">
  // The room file: stereo convolution with a BRIR WAV, 4 channels (L>L, L>R, R>L, R>R) or 2 (L>L, R>R). After the equalizer, before the
  // output. Atmos songs rendered for headphones skip it (core/store.svelte.ts).
  import { brir, chooseBrir, removeBrir, setBrir } from "../core/brir.svelte";
  import { computerConv, convolvesComputer, removeFromComputer, resend } from "../core/convolution.svelte";
  import { globalMode } from "../core/global.svelte";
  import { report } from "../player/actions";
  import Switch from "../player/ui/Switch.svelte";

  let input: HTMLInputElement;
  const st = $derived(globalMode.status);
  const where = $derived(!st?.enabled || !st.active ? ""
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
    <div class="t">Room file<small>{brir.name ?? "A room's sound for headphones (BRIR): a WAV with 4 channels, L to L, L to R, R to L, R to R."}</small></div>
    {#if brir.name}<button class="btn" onclick={() => run(removeBrir().then(removeFromComputer))}>Remove</button>{/if}
    <button class="btn" onclick={() => input.click()}>Load file</button>
    <input bind:this={input} type="file" accept=".wav,audio/wav,audio/x-wav" hidden onchange={pick} />
    <Switch label="Room file" checked={brir.enabled} disabled={!brir.name} onchange={(v) => run(setBrir({ enabled: v }))} />
  </div>
  {#if where && brir.name}<div class="set-row"><small class="t">{where}</small></div>{/if}
  {#if problem}<div class="lab set-row"><div class="t err" role="alert">{problem}</div>{#if computerConv.error}<button class="btn" onclick={resend}>Try again</button>{/if}</div>{/if}
</div>

<style>
  .err { color: var(--error); }
</style>
