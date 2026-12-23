<script lang="ts">
  import { BOOST_CURVES } from "../../shared/boostcurves";
  import type { CurveKind } from "../../shared/types";
  import { untrack } from "svelte";
  import { app } from "../core";
  import { features } from "../core/platform";
  import Seg from "../player/ui/Seg.svelte";
  import Switch from "../player/ui/Switch.svelte";
  import { tip } from "../player/ui/tip.svelte";
  import { earLabel } from "./util";
  import BoostChart from "./BoostChart.svelte";
  import { PL, PR } from "./graphScale";
  import NumberRow from "./NumberRow.svelte";
  import LevelScale from "./LevelScale.svelte";
  import ResponseGraph from "./ResponseGraph.svelte";
  import { preview } from "./previewState.svelte";
  import { fmtLevel, levelRange, marksOf, previewEar, previewLevel, previewRange, setListeningLevel } from "./util";

  // `height`: of the plot. `bare`: inside a card of the caller's.
  let { onsetup, height = 280, bare = false }: { onsetup: () => void; height?: number; bare?: boolean } = $props();

  const marks = $derived(marksOf(app.settings.markers));
  const range = $derived(previewRange());
  let axis = $state<[number, number]>(); // the levels the "by volume" plot runs over
  const along = $derived<[number, number]>(preview.view === "volume" && axis ? [Math.min(axis[0], range[0]), axis[1]] : range);
  // The graph follows what plays until its slider is moved; when the volume moves again it follows again.
  $effect(() => {
    const now = Math.round(app.live.levelDb * 10) / 10;
    untrack(() => { if (preview.at !== null && preview.at !== now) preview.slider = null; preview.at = now; });
  });
  const level = $derived(previewLevel());
  // One step is half a percent of the range; small steps keep the thumb under the mouse.
  const step = $derived((levelRange(app.settings).maxDb - levelRange(app.settings).minDb) / 200);

  const shownEar = $derived(previewEar());
  const tooLoud = $derived(!preview.follow && app.live.levelDb > range[1] + 0.05); // the playing level is above what the slider can set: syncing to it is not possible
  const inexact = $derived(!features.volumeRead || !!app.settings.gear.estimated || app.settings.gear.maxFrom === "db"); // the level is a guess, not a measurement
  const ovr = $derived(preview.follow ? undefined : null);
</script>

<div class={bare ? "bare" : "set-card pad"}>
<div class="hd">
  <div class="views"><Seg label="Preview" value={preview.view} options={[{ id: "volume", label: "By volume" }, { id: "response", label: "Frequencies" }]} onpick={(v) => (preview.view = v as typeof preview.view)} /></div>
  <NumberRow {level} override={preview.view === "response" ? ovr : null} />
</div>
<div class="graph">
  {#if preview.view === "response"}<ResponseGraph {level} override={ovr} {height} />{:else}<BoostChart target={shownEar} head={false} {height} bind:axis />{/if}
</div>
<!-- by volume the slider is the plot's volume axis; under the frequencies it is a control of its own -->
{#if preview.view === "response"}<div class="volhd">Volume</div>{/if}
<LevelScale label="Preview level" value={level} min={along[0]} max={along[1]} limit={range[1]} left={preview.view === "volume" ? PL : 9} right={preview.view === "volume" ? PR : 9} {step} marks={marks.map((m) => ({ ...m, text: fmtLevel(m.db) }))} text={fmtLevel(level)} oninput={(v) => { if (preview.follow) setListeningLevel(v); else preview.slider = v; }} />
<div class="ctl">
  {#if inexact}<span class="est" use:tip={features.volumeRead ? "The exact sensitivity and amp output are not set (Volume, under Headphones). The boost works all the same." : `The ${features.volumeName} is not read, so Dreepy estimates how loud it is. The boost works all the same.`}>Estimated level</span>{/if}
  {#if !marks.length}
    <button class="btn" onclick={onsetup}>Set markers</button>
  {/if}
  {#if preview.view === "volume" && app.settings.earResults.length}
    <label class="ear">Set by ear dots
      <select class="input" value={shownEar?.id ?? ""} onchange={(e) => (preview.earId = e.currentTarget.value)}><button><selectedcontent></selectedcontent></button>
        <option value="">None</option>
        {#each app.settings.earResults as r (r.id)}<option value={r.id}>{earLabel(r)}</option>{/each}
      </select>
    </label>
    {#if shownEar}
      <label class="ear">Fit
        <select class="input" value={preview.showFit ? preview.fitKind : ""} onchange={(e) => { const v = e.currentTarget.value; preview.showFit = v !== ""; if (v) preview.fitKind = v as CurveKind; }}><button><selectedcontent></selectedcontent></button>
          <option value="">None</option>
          {#each BOOST_CURVES as c (c.kind)}<option value={c.kind}>{c.label}</option>{/each}
        </select>
      </label>
    {/if}
  {/if}
  <span class="follow" class:off={tooLoud} use:tip={(tooLoud ? "Greyed out: the playing volume is above the highest level the slider can set. " : "") + "On: the preview follows your real volume and the playing song, and the slider changes the real volume" + (features.systemVolume ? " (your Windows volume)." : " (the player volume).") + " Off: the slider only previews, and nothing you hear changes."}>Follow what plays<Switch label="Follow what plays" disabled={tooLoud} checked={preview.follow} onchange={(v) => (preview.follow = v)} /></span>
</div>
</div>

<style>
  .bare { padding: 14px 16px 12px; font-size: 14px; line-height: 20px; }
  .est { font-size: 12px; color: var(--text2); }
  .hd { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px 24px; margin-bottom: 12px; }
  .views { width: 280px; max-width: 100%; }
  .graph { min-width: 0; margin-bottom: 2px; }
  .volhd { margin: 20px 0 4px; font-size: 12px; color: var(--text2); }
  .ctl { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; margin-top: 8px; }
  label { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--text2); }
  .follow { display: flex; flex: 0 1 auto; min-width: 0; align-items: center; gap: 8px; min-height: 24px; margin-left: auto; font-size: 12px; color: var(--text2); }
  .follow.off { opacity: .6; }
  .ear { min-width: 0; flex: 0 1 auto; white-space: nowrap; }
  .ear select { width: auto; min-width: 0; max-width: min(260px, 100%); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
