<script lang="ts">
  // One Set by ear result: what was chosen at each level, the curve of the chosen type that fits it, and "Calculate" to put that curve in this profile's groups.
  import { BOOST_CURVES, curveInfo } from "../../shared/boostcurves";
  import type { CurveKind, EarResult } from "../../shared/types";
  import { preview } from "./previewState.svelte";
  import { player } from "../core";
  import Icon from "../player/ui/Icon.svelte";
  import { tip } from "../player/ui/tip.svelte";
  import { earMarker, earRows, fmt, fmtLevel, sgn, sendEar } from "./util";

  let { r, ondelete, onedit }: { r: EarResult; ondelete?: () => void; onedit?: () => void } = $props();
  const rows = $derived(earRows(r, preview.fitKind));
  const info = $derived(curveInfo(preview.fitKind));
  const can = $derived(rows.some((x) => x.sendable));
  const first = $derived(r.points[0]!);
  const fullAt = $derived(earMarker(r)?.name ?? fmtLevel(first.levelDb));
  // the fitted values of the curve, by name ("as it is" when the fit keeps the group's own)
  function values(x: (typeof rows)[number]): string[] {
    const f = x.fit!;
    if (f.kind === "lut") return [f.params ? `table of ${f.params.lut?.length ?? 0} points` : "table as it is"];
    return info.params.map((p) => (f.params ? `${p.label} ${fmt(f.params[p.key] ?? p.def)}` : `${p.label} as it is`));
  }
  const suggest = (x: (typeof rows)[number]) => (x.fit ? [`${info.label}`, `Max gain ${sgn(x.fit.gainDb)}`, ...values(x), `Full at ${fullAt}`].join(", ") : "No fit: the quietest level is not below flat");
  function pick(v: CurveKind) { preview.fitKind = v; preview.earId = r.id; preview.showFit = true; }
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
    <span class="when">{r.name || new Date(r.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span>
    <span class="song">{r.name ? `${new Date(r.at).toLocaleDateString([], { dateStyle: "medium" })} · ` : ""}{r.song}</span>
    <span class="grow"></span>
    {#if sent}<span class="muted" role="status">Sent</span>{/if}
    <select class="input fit" aria-label="Curve type to fit" value={preview.fitKind} onchange={(e) => pick(e.currentTarget.value as CurveKind)} use:tip={"The curve type fitted to this result, also drawn dashed on the volume change preview"}><button><selectedcontent></selectedcontent></button>
      {#each BOOST_CURVES as c (c.kind)}<option value={c.kind}>{c.label}</option>{/each}
    </select>
    <button class="btn" disabled={!can} onclick={send} use:tip={"Put the suggested curve, max gain and full at in this profile's groups"}>Calculate {info.kind === "power" ? "power function" : info.label.toLowerCase()}</button>
    {#if onedit}<button class="btn" disabled={!player.current} onclick={onedit} use:tip={player.current ? "Change the gains of this result again" : "Load a song in the player first"}>Edit</button>{/if}
    {#if ondelete}<button class="btn minimal" aria-label="Delete result" onclick={ondelete}><Icon name="trash" size={14} /></button>{/if}
  </div>
  <div class="lv">{#each r.points as p, i}{#if i}<span class="muted"> &rarr; </span>{/if}{p.name === fmtLevel(p.levelDb) ? "" : `${p.name} `}{fmtLevel(p.levelDb)}{/each}</div>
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
  .when { font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .song { color: var(--text2); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .grow { flex: 1; }
  .fit { width: auto; }
  .lv { font-variant-numeric: tabular-nums; }
  .row { display: flex; flex-wrap: wrap; gap: 4px 16px; padding-top: 8px; border-top: 1px solid var(--line); }
  .nm { width: 160px; font-weight: 600; }
  .pts { flex: 1 1 280px; display: flex; flex-wrap: wrap; gap: 4px 16px; }
  .num { font-variant-numeric: tabular-nums; white-space: nowrap; }
  .sug { flex: 1 1 100%; }
</style>
