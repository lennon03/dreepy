<script lang="ts">
  // One Set by ear result: what was chosen at each volume, "Use this sound" (with Undo), and the curve through it under Curve.
  import { BOOST_CURVES, curveInfo } from "../../shared/boostcurves";
  import { flatAt } from "../../shared/math";
  import type { CurveKind, EarResult } from "../../shared/types";
  import { app, player } from "../core";
  import Icon from "../player/ui/Icon.svelte";
  import { tip } from "../player/ui/tip.svelte";
  import BoostChart from "./BoostChart.svelte";
  import { canUndoResult, undoResult, useResult } from "./earSession.svelte";
  import { preview } from "./previewState.svelte";
  import { earFitAt, earInUse, earRows, fmt, fmtLevel, groupColor, sgn } from "./util";

  let { r, chart = false, ondelete, onedit }: { r: EarResult; chart?: boolean; ondelete?: () => void; onedit?: () => void } = $props();
  const s = $derived(app.settings);
  const rows = $derived(earRows(r, preview.fitKind));
  const info = $derived(curveInfo(preview.fitKind));
  const can = $derived(rows.some((x) => x.sendable));
  const used = $derived(earInUse(r));
  const undo = $derived(canUndoResult(r.id));
  const color = (id: string) => { const i = s.groups.findIndex((g) => g.id === id); return i < 0 ? "var(--text-off)" : groupColor(i); };
  // the fitted values of the curve, by name ("as it is" when the fit keeps the group's own)
  function values(x: (typeof rows)[number]): string {
    const f = x.fit;
    if (!f) return "No curve: the quietest volume is not below full";
    const v = f.kind === "lut" ? [f.params ? `table of ${f.params.lut?.length ?? 0} points` : "table as it is"]
      : info.params.map((p) => (f.params ? `${p.label} ${fmt(f.params[p.key] ?? p.def)}` : `${p.label} as it is`));
    return [`${sgn(f.gainDb)} dB at ${fmtLevel(flatAt(s) - f.spanDb)}`, ...v, ...(f.exact ? [] : [`up to ${fmt(f.missDb, 1)} dB off the dots`])].join(", ");
  }
  function pick(v: CurveKind) { preview.fitKind = v; preview.earId = r.id; preview.showFit = true; }
  const view = $derived({ blind: true, points: r.points, groups: rows.filter((x) => x.group).map((x) => x.id), curve: (id: string, l: number) => { const row = rows.find((x) => x.id === id); return row ? earFitAt(row, l) : NaN; } });
</script>

<div class="card">
  <div class="top">
    <span class="name">
      <b class="ellipsis">{r.name || r.song || "Result"}</b>
      <small class="ellipsis">{[...(r.name && r.song ? [r.song] : []), new Date(r.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })].join(" · ")}</small>
    </span>
    {#if used}<span class="used" role="status"><Icon name="check" size={16} />In use</span>
    {:else}<button class="btn primary" disabled={!can} onclick={() => useResult(r)}>Use this sound</button>{/if}
    {#if undo}<button class="btn" onclick={undoResult} use:tip={"Back to the sound from before"}>Undo</button>{/if}
    {#if onedit}<button class="btn" disabled={!player.current} onclick={onedit} title={player.current ? "" : "Play a song first"}>Edit</button>{/if}
    {#if ondelete}<button class="btn minimal" aria-label="Delete result" onclick={ondelete}><Icon name="trash" size={14} /></button>{/if}
  </div>
  {#if chart}<div><BoostChart level={app.live.levelDb} height={240} ear={view} names /></div>{/if}
  <div class="tbl"><table>
    <thead><tr><th></th>{#each r.points as p}<th>{p.name === fmtLevel(p.levelDb) || !p.name ? "" : `${p.name} `}<span>{fmtLevel(p.levelDb)}</span></th>{/each}</tr></thead>
    <tbody>{#each rows as x (x.id)}
      <tr><th><i style:background={color(x.id)}></i>{x.name}{#if !x.group}<span title="Not in this profile"> (gone)</span>{/if}</th>{#each x.boosts as b}<td>{sgn(b)}<small>&nbsp;dB</small></td>{/each}</tr>
    {/each}</tbody>
  </table></div>
  <details>
    <summary>Curve</summary>
    <div class="curve">
      <select class="input" aria-label="Curve type to fit" value={preview.fitKind} onchange={(e) => pick(e.currentTarget.value as CurveKind)}><button><selectedcontent></selectedcontent></button>
        {#each BOOST_CURVES as c (c.kind)}<option value={c.kind}>{c.label}</option>{/each}
      </select>
      <div>{#each rows as x (x.id)}<p><b>{x.name}</b> {values(x)}</p>{/each}</div>
    </div>
  </details>
</div>

<style>
  .card { display: flex; flex-direction: column; gap: 12px; min-width: 0; padding: 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--row-alt); font-size: 14px; line-height: 20px; }
  .top { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .name { flex: 1 1 160px; min-width: 0; display: flex; flex-direction: column; }
  .name b { font-weight: 600; }
  .name small { font-size: 12px; line-height: 18px; color: var(--text2); }
  .used { display: flex; align-items: center; gap: 4px; padding: 0 4px; color: var(--good); font-weight: 500; }
  .tbl { overflow-x: auto; }
  table { border-collapse: collapse; font-variant-numeric: tabular-nums; white-space: nowrap; }
  th { text-align: left; font-weight: 500; }
  :is(th, td) { padding: 4px 24px 4px 0; }
  thead th { font-size: 12px; color: var(--text2); }
  thead th span { opacity: .8; }
  tbody th i { display: inline-block; width: 8px; height: 8px; margin-right: 8px; border-radius: 50%; }
  tbody th span { color: var(--text2); font-weight: 400; }
  td small { font-size: inherit; }
  @media (max-width: 700px) { :is(th, td) { padding-right: 12px; } td small { display: none; } }
  summary { width: max-content; font-size: 12px; color: var(--text2); cursor: pointer; }
  summary:hover { color: var(--text); }
  .curve { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 8px 16px; margin-top: 8px; font-size: 12px; color: var(--text2); }
  .curve > div { flex: 1 1 240px; min-width: 0; }
  .curve p { margin: 0; }
  .curve p b { font-weight: 600; color: var(--text); }
</style>
