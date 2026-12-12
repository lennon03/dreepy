<script lang="ts">
  // A settings row: a title with a hint, and a number field.
  import NumInput from "./NumInput.svelte";
  let { title, sub = "", value, min, max, step, onchange, disabled = false }: {
    title: string; sub?: string; value: number; min: number; max: number; step: number; onchange: (v: number) => void; disabled?: boolean;
  } = $props();
</script>
<div class="lab"><div class="t">{title}{#if sub}<small>{sub}</small>{/if}</div><NumInput {value} {min} {max} {step} decimals={step < 0.5 ? 2 : 1} {onchange} {disabled} /></div>
