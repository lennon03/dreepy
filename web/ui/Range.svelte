<script lang="ts">
  // A plain slider with a thumb, for the big single choices (the boost amount, the home page's volume). 0..1 or the caller's own units.
  let { value, min = 0, max = 1, step = 0.01, label, text, disabled = false, oninput }: {
    value: number; min?: number; max?: number; step?: number; label: string; text?: string; disabled?: boolean; oninput: (v: number) => void;
  } = $props();
  const part = $derived(((value - min) / (max - min)) * 100);
</script>
<input type="range" {min} {max} {step} {value} {disabled} aria-label={label} aria-valuetext={text} style:--part="{part}%" oninput={(e) => oninput(+e.currentTarget.value)} />
<style>
  input { appearance: none; display: block; width: 100%; height: 24px; margin: 0; background: none; cursor: pointer; }
  input::-webkit-slider-runnable-track { height: 6px; border-radius: 3px; background: linear-gradient(to right, var(--primary) var(--part), var(--range-track) 0); }
  input::-moz-range-track { height: 6px; border-radius: 3px; background: var(--range-track); }
  input::-moz-range-progress { height: 6px; border-radius: 3px; background: var(--primary); }
  input::-webkit-slider-thumb { appearance: none; width: 18px; height: 18px; margin-top: -6px; border-radius: 50%; background: var(--text); }
  input::-moz-range-thumb { width: 18px; height: 18px; border: 0; border-radius: 50%; background: var(--text); }
  input:focus-visible { outline: none; }
  input:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 2px var(--bg1), 0 0 0 4px var(--toggled); }
  input:focus-visible::-moz-range-thumb { box-shadow: 0 0 0 2px var(--bg1), 0 0 0 4px var(--toggled); }
  input:disabled { opacity: .5; cursor: default; }
</style>
