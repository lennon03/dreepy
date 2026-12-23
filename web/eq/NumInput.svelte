<script lang="ts">
  // Number field: only valid numbers in range are committed; empty or invalid text is ignored.
  // It needs a name for screen readers: `label` (or a <label for={id}>), else `title` is used.
  let { value, min, max, step = 0.1, decimals = 2, onchange, width = "5.6em", title = "", label = "", id, describedby, disabled = false }: {
    value: number; min: number; max: number; step?: number; decimals?: number;
    onchange: (v: number) => void; width?: string; title?: string; label?: string; id?: string; describedby?: string; disabled?: boolean;
  } = $props();

  let text = $state("");
  let focused = $state(false);

  const show = (v: number) => (Number.isFinite(v) ? String(+v.toFixed(decimals)) : "");
  $effect(() => { const v = value; if (!focused) text = show(v); });

  function parse(t: string): number | null {
    const s = t.trim().replace(",", ".");
    if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }
  function commit(v: number) {
    const c = Math.min(max, Math.max(min, v));
    if (Number.isFinite(c) && c !== value) onchange(c);
  }
  function oninput() {
    const n = parse(text);
    if (n !== null && n >= min && n <= max) commit(n);
  }
  function onblur() {
    focused = false;
    const n = parse(text);
    if (n !== null && text !== show(value)) commit(n); // untouched: a value out of range or with more decimals stays
    text = show(value);
  }
  function onkeydown(e: KeyboardEvent) {
    if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur();
    else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const n = parse(text) ?? value;
      const v = n + (e.key === "ArrowUp" ? step : -step);
      commit(v);
      text = show(Math.min(max, Math.max(min, v)));
    }
  }
</script>

<input class="input num" type="text" inputmode="decimal" style:width bind:value={text} {title} {id} {disabled}
  aria-label={label || undefined} aria-describedby={describedby}
  onfocus={() => (focused = true)} {oninput} {onblur} {onkeydown} />

<style>
  .num { text-align: right; }
</style>
