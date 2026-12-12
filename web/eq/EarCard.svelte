<script lang="ts">
  // One Set by ear result: what was chosen at the two levels, the curve that fits it, and Send to put that curve in this profile's groups.
  import type { EarResult } from "../../shared/types";
  import Icon from "../player/ui/Icon.svelte";
  import { tip } from "../player/ui/tip.svelte";
  import { earMarker, earRows, fmt, sgn, sendEar } from "./util";

  let { r, ondelete }: { r: EarResult; ondelete?: () => void } = $props();
  const rows = $derived(earRows(r));
  const can = $derived(rows.some((x) => x.sendable));
  const fullAt = $derived(earMarker(r)?.name ?? `${fmt(r.quiet.levelDb, 1)} dB`);
  const suggest = (x: (typeof rows)[number]) => (x.fit ? `Max gain ${sgn(x.fit.gainDb)}, ${x.fit.power === null ? "Power as it is" : `Power ${fmt(x.fit.power)}`}, Full at ${fullAt}` : "No fit: the quiet level is not below flat");
  let sent = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  function send() {
    if (!sendEar(r)) return;
    sent = true;
    clearTimeout(timer);
    timer = setTimeout(() => (sent = false), 2000);
  }
</script>

<div class="card">
  <div class="top">
    <span class="when">{new Date(r.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span>
    <span class="song">{r.song}</span>
    <span class="grow"></span>
    {#if sent}<span class="muted" role="status">Sent</span>{/if}
    <button class="btn" disabled={!can} onclick={send} use:tip={"Put the suggested max gain, power and full at in this profile's groups"}>Send</button>
    {#if ondelete}<button class="btn minimal" aria-label="Delete result" onclick={ondelete}><Icon name="trash" size={14} /></button>{/if}
  </div>
  <div class="lv">{r.quiet.name} {fmt(r.quiet.levelDb, 1)} dB <span class="muted">&rarr;</span> {r.loud.name} {fmt(r.loud.levelDb, 1)} dB</div>
  {#each rows as x (x.id)}
    <div class="row">
      <span class="nm">{x.name}{#if !x.group} <span class="muted">(not in this profile)</span>{/if}</span>
      <span class="num">{r.quiet.name} {sgn(x.bq)} dB</span>
      <span class="num">{r.loud.name} {sgn(x.bl)} dB</span>
      <span class="muted sug">{suggest(x)}{x.fit && !x.fit.exact ? " (closest fit)" : ""}</span>
    </div>
  {/each}
</div>

<style>
  .card { display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; border: 1px solid var(--border); border-radius: 6px; background: var(--row-alt); font-size: 14px; line-height: 21px; }
  .top { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .when { font-weight: 600; }
  .song { color: var(--text2); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .grow { flex: 1; }
  .lv { font-variant-numeric: tabular-nums; }
  .row { display: flex; flex-wrap: wrap; gap: 2px 14px; padding-top: 4px; border-top: 1px solid var(--border); }
  .nm { width: 160px; font-weight: 600; }
  .num { font-variant-numeric: tabular-nums; }
  .sug { flex: 1 1 260px; }
</style>
