<script lang="ts">
  // One Set by ear result: what was chosen at each level, the curve that fits it, and "Calculate power function" to put that curve in this profile's groups.
  import type { EarResult } from "../../shared/types";
  import { player } from "../core";
  import Icon from "../player/ui/Icon.svelte";
  import { tip } from "../player/ui/tip.svelte";
  import { earMarker, earRows, fmt, sgn, sendEar } from "./util";

  let { r, ondelete, onedit }: { r: EarResult; ondelete?: () => void; onedit?: () => void } = $props();
  const rows = $derived(earRows(r));
  const can = $derived(rows.some((x) => x.sendable));
  const first = $derived(r.points[0]!);
  const fullAt = $derived(earMarker(r)?.name ?? `${fmt(first.levelDb, 1)} dB`);
  const suggest = (x: (typeof rows)[number]) => (x.fit ? `Max gain ${sgn(x.fit.gainDb)}, ${x.fit.power === null ? "Power as it is" : `Power ${fmt(x.fit.power)}`}, Full at ${fullAt}` : "No fit: the quietest level is not below flat");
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
    <button class="btn" disabled={!can} onclick={send} use:tip={"Put the suggested max gain, power and full at in this profile's groups"}>Calculate power function</button>
    {#if onedit}<button class="btn" disabled={!player.current} onclick={onedit} use:tip={player.current ? "Change the gains of this result again" : "Load a song in the player first"}>Edit</button>{/if}
    {#if ondelete}<button class="btn minimal" aria-label="Delete result" onclick={ondelete}><Icon name="trash" size={14} /></button>{/if}
  </div>
  <div class="lv">{#each r.points as p, i}{#if i}<span class="muted"> &rarr; </span>{/if}{p.name} {fmt(p.levelDb, 1)} dB{/each}</div>
  {#each rows as x (x.id)}
    <div class="row">
      <span class="nm">{x.name}{#if !x.group} <span class="muted">(not in this profile)</span>{/if}</span>
      <span class="pts">{#each x.boosts as b, i}<span class="num">{r.points[i]!.name} {sgn(b)} dB</span>{/each}</span>
      <span class="muted sug">{suggest(x)}{x.fit && !x.fit.exact ? ` (closest fit, up to ${fmt(x.fit.missDb, 1)} dB off)` : ""}</span>
    </div>
  {/each}
</div>

<style>
  .card { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--row-alt); font-size: 14px; line-height: 20px; }
  .top { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .when { font-weight: 600; }
  .song { color: var(--text2); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .grow { flex: 1; }
  .lv { font-variant-numeric: tabular-nums; }
  .row { display: flex; flex-wrap: wrap; gap: 4px 16px; padding-top: 8px; border-top: 1px solid var(--line); }
  .nm { width: 160px; font-weight: 600; }
  .pts { flex: 1 1 280px; display: flex; flex-wrap: wrap; gap: 4px 16px; }
  .num { font-variant-numeric: tabular-nums; white-space: nowrap; }
  .sug { flex: 1 1 100%; }
</style>
