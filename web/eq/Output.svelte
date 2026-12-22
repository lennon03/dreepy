<script lang="ts">
  // Advanced: what Equalizer APO or EasyEffects was last given, as the helper reports it. Nothing here is worked out by the page.
  import type { GlobalOutput } from "../../shared/global";
  import { backend } from "../core/backend";
  import { helper } from "../core/helper.svelte";
  import { nav } from "../player/nav.svelte";
  import { eqName } from "./globalText";
  import { fmt, sgn } from "./util";

  let out = $state<GlobalOutput | "none" | "old" | null>(null);
  let shown = $state(0);
  let copied = $state(false);
  $effect(() => {
    void helper.connected;
    let gone = false, timer: ReturnType<typeof setTimeout>;
    const ask = async () => { const r = await backend.globalOutput(); if (gone) return; out = r; timer = setTimeout(ask, 1000); };
    void ask();
    return () => { gone = true; clearTimeout(timer); };
  });
  const o = $derived(out && typeof out === "object" ? out : null);
  const p = $derived(o?.pregain ?? null);
  const wanted = $derived(p ? p.correctionDb + p.tableDb : 0);
  const most = $derived(p ? 0 - p.songPeakDb - p.boostPeakDb - p.convPeakDb : 0);
  const text = $derived(o?.texts[Math.min(shown, o.texts.length - 1)] ?? null);
  const TYPES = { pk: "Peak", lsq: "Low shelf", hsq: "High shelf" };
  const ago = (s: number) => (s < 2 ? "just now" : s < 90 ? `${s} s ago` : `${Math.round(s / 60)} min ago`);
  async function copy() { try { await navigator.clipboard.writeText(text!.text); copied = true; setTimeout(() => (copied = false), 1500); } catch { /* not allowed */ } }
</script>

{#if out === "none"}<div class="set-card pad"><p>The helper is not connected.</p></div>
{:else if out === "old"}<div class="set-card pad"><p>Update the helper and the extension to see this.</p></div>
{:else if o && !o.backend}<div class="set-card pad"><p>{eqName()} was not found.</p></div>
{:else if o}
  {#if p}
    <section class="set-sec"><div class="set-sec-hd"><h3 class="sec-title">Pregain</h3><span class="when">Sent {ago(o.secondsAgo ?? 0)}</span></div>
      <div class="set-card pad">
        <div class="big">{sgn(p.gainDb, 2)} dB</div>
        <table aria-label="Pregain">
          <tbody>
            <tr><td>Loudness correction</td><td class="n">{sgn(p.correctionDb, 2)} dB</td></tr>
            <tr><td>Preamp and volume limit</td><td class="n">{sgn(p.tableDb, 2)} dB</td></tr>
            <tr class="sum" class:used={wanted <= most}><td>Wanted</td><td class="n">{sgn(wanted, 2)} dB</td></tr>
            <tr><td>Song peak</td><td class="n">{sgn(p.songPeakDb, 2)} dB</td></tr>
            <tr><td>Peak of the filters</td><td class="n">{sgn(p.boostPeakDb, 2)} dB</td></tr>
            {#if p.convPeakDb}<tr><td>Peak of the convolution</td><td class="n">{sgn(p.convPeakDb, 2)} dB</td></tr>{/if}
            <tr class="sum" class:used={wanted > most}><td>Most without clipping</td><td class="n">{sgn(most, 2)} dB</td></tr>
          </tbody>
        </table>
        <p>The lower of the two is sent.</p>
      </div></section>
    <section class="set-sec"><div class="set-sec-hd"><h3 class="sec-title">Filters</h3><span class="when">{o.filters.length}</span></div>
      <div class="set-card pad">
        {#if o.filters.length}
          <table class="f" aria-label="Filters">
            <thead><tr><th>#</th><th>Type</th><th class="n">Frequency</th><th class="n">Gain</th><th class="n">Q</th></tr></thead>
            <tbody>{#each o.filters as f, i (i)}<tr class:idle={!f.gainDb}><td>{i + 1}</td><td>{TYPES[f.type]}</td><td class="n">{fmt(f.freq, f.freq % 1 ? 1 : 0)} Hz</td><td class="n">{sgn(f.gainDb, 2)} dB</td><td class="n">{fmt(f.q, 2)}</td></tr>{/each}</tbody>
          </table>
        {:else}<p>None</p>{/if}
        {#if o.convolution}<div class="conv"><span>Convolution</span><b class="ellipsis">{o.convolution}</b></div>{/if}
      </div></section>
  {:else}
    <div class="set-card pad off"><p>Nothing is applied. Turn on Whole computer to send your sound here.</p><button class="btn" onclick={() => (nav.main.page = "where")}>Where it works</button></div>
  {/if}
  {#if text}
    <section class="set-sec"><div class="set-sec-hd"><h3 class="sec-title">{o.backend === "easyeffects" ? "Commands" : "Files"}</h3></div>
      <div class="set-card file">
        <div class="bar">
          {#if o.texts.length > 1}<div class="names" role="group" aria-label="File">{#each o.texts as t, i (t.name)}<button class:on={t === text} aria-pressed={t === text} onclick={() => (shown = i)}>{t.name}</button>{/each}</div>{/if}
          <span class="path ellipsis">{text.where}</span>
          <button class="btn sm" onclick={copy}>{copied ? "Copied" : "Copy"}</button>
        </div>
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (it scrolls) -->
        <pre tabindex="0" aria-label={text.name}>{text.text}</pre>
      </div></section>
  {/if}
{/if}

<style>
  p { color: var(--text2); font-size: 13px; line-height: 20px; }
  .when { margin-left: auto; font-size: 13px; color: var(--text2); font-variant-numeric: tabular-nums; }
  .big { margin-bottom: 12px; font-size: 32px; line-height: 40px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .big ~ p { margin-top: 8px; }
  .off { display: flex; align-items: center; gap: 16px; }
  .off p { flex: 1; }
  table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 14px; line-height: 20px; font-variant-numeric: tabular-nums; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
  td, th { padding: 5px 12px; text-align: left; font-weight: 400; }
  th { color: var(--text2); border-bottom: 1px solid var(--line); }
  td:first-child { color: var(--text2); }
  .n { text-align: right; white-space: nowrap; }
  tr.sum td { font-weight: 600; border-bottom: 1px solid var(--line); }
  tr.sum:last-child td { border-bottom: 0; }
  tr.used td { color: var(--text); background: var(--row-current); }
  tr.idle td { color: var(--text2); }
  .conv { display: flex; gap: 16px; justify-content: space-between; margin-top: 12px; font-size: 14px; line-height: 20px; }
  .conv span { color: var(--text2); }
  .file { padding: 0; overflow: hidden; }
  .bar { display: flex; align-items: center; gap: 12px; padding: 8px 12px; border-bottom: 1px solid var(--line); }
  .names { display: flex; gap: 4px; flex: none; }
  .names button { padding: 0 10px; border-radius: 6px; font-size: 13px; line-height: 28px; color: var(--text2); }
  .names button:hover { background: var(--row-hover); }
  .names button.on { background: var(--row-current); color: var(--text); }
  .path { flex: 1; min-width: 0; font-size: 12px; color: var(--text2); }
  pre { max-height: 420px; margin: 0; padding: 12px 16px; overflow: auto; font: 12px/19px ui-monospace, Consolas, "DejaVu Sans Mono", monospace; tab-size: 4; user-select: text; }
</style>
