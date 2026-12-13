<script lang="ts">
  // A settings row: a title with a hint, and a number field. The title is the field's label, the hint its description.
  import NumInput from "./NumInput.svelte";
  let { title, sub = "", value, min, max, step, onchange, disabled = false }: {
    title: string; sub?: string; value: number; min: number; max: number; step: number; onchange: (v: number) => void; disabled?: boolean;
  } = $props();
  const id = $props.id();
</script>
<div class="lab set-row"><div class="t"><label for={id}>{title}</label>{#if sub}<small id="{id}-sub">{sub}</small>{/if}</div><NumInput {id} describedby={sub ? `${id}-sub` : undefined} {value} {min} {max} {step} decimals={step < 0.5 ? 2 : 1} {onchange} {disabled} /></div>
