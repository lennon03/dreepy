<script lang="ts">
  // The Isolation tab: the speakers as they stand in the room and the song's objects, each with its level now. A click plays only that one.
  import { player } from "../../core";
  import { MIX } from "../../../shared/spatial/kinds";
  import { NB } from "../../../shared/spatial/levels";
  import Icon from "../ui/Icon.svelte";
  import Scroll from "../ui/Scroll.svelte";
  import Switch from "../ui/Switch.svelte";
  import { tip } from "../ui/tip.svelte";
  import { BAND_COLORS, KIND_SIGNS } from "./colors";
  import type { Display } from "./display";
  import { canIsolate, followKind, heard, hearGroup, hearKind, hearOnly, hearPart, hears, hearsKind, hearsOnly, isolation, listed, nameOf, objectName, onlyMask, playOnly, silent, type Kind } from "./isolate.svelte";
  import { kindMask, kindsOf } from "./kindMask";
  import { monitor } from "./monitor.svelte";

  // three columns, seen from behind the listener; -1 is an empty place
  const FLOOR = [0, 2, 1, 6, 3, 7, 4, -1, 5], CEILING = [8, -1, 9, 10, -1, 11];
  /** What a button says; its place and the heading say the rest. */
  const SHORT = ["Left", "Right", "Center", "Sub", "Back left", "Back right", "Side left", "Side right", "Front left", "Front right", "Back left", "Back right"];
  const maskOf = (list: number[]) => list.reduce((m, i) => (i < 0 ? m : m | (1 << i)), 0);
  const objects = $derived(Array.from({ length: 16 }, (_, i) => i).filter((i) => listed() & (1 << i)));
  let kinds = $state<number[]>(Array(16).fill(-1)); // -1: not judged
  const sounding = $derived(monitor.known & monitor.heard);
  // the chosen kind keeps its button when no object carries it any more: it is the way back
  const groups = $derived([...new Set([...kindsOf(kinds, sounding), ...(isolation.group !== null && player.solo ? [isolation.group] : [])])].sort());
  const ready = $derived(canIsolate());
  const now = $derived(heard());

  const bars: Record<Kind, (HTMLElement | null)[]> = { speakers: [], objects: [] };
  function tone(t: Float32Array, i: number): string {
    let best = 0;
    for (let b = 1; b < NB; b++) if (t[i * NB + b]! > t[i * NB + best]!) best = b;
    return BAND_COLORS[best]!;
  }
  function draw(d: Display) {
    bars.speakers.forEach((el, i) => { if (el) { el.style.transform = `scaleX(${d.level[i]!.toFixed(3)})`; el.style.background = tone(d.tone, i); } });
    bars.objects.forEach((el, i) => { if (el) el.style.transform = `scaleX(${(d.loud[i]! * d.shown[i]!).toFixed(3)})`; });
    // a mix that does not sound may just not have been judged yet (a new Display holds MIX)
    d.kind.forEach((k, i) => { const now = k !== MIX || d.shown[i]! > 0 ? k : -1; if (kinds[i] !== now) kinds[i] = now; });
  }
  // more of the song is read while it plays: an object that leaves its speaker changes sides
  $effect(() => { const k = isolation.only; if (k && player.solo && onlyMask(k) !== player.solo.objects) playOnly(k); });
  $effect(() => followKind(kinds));
  $effect(() => monitor.look(draw));
  $effect(() => { player.playing; player.current; monitor.follow(); });
</script>
{#snippet part(kind: Kind, i: number)}
  <button class="part" class:on={hears(kind, i)} aria-pressed={hears(kind, i)} aria-label={kind === "objects" ? objectName(i, kinds[i]!) : nameOf(kind, i)} disabled={!ready || silent(kind, i)}
    onclick={(e) => hearPart(kind, i, e.shiftKey || e.ctrlKey || e.metaKey)} use:tip={silent(kind, i) ? "Not part of the headphone sound" : kind === "speakers" ? nameOf(kind, i) : monitor.loose & (1 << i) ? "Placed in the room" : "On a speaker"}>
    <span class:word={kind === "speakers"}>{kind === "objects" ? i : SHORT[i]}{#if kind === "objects" && KIND_SIGNS[kinds[i]!]}<Icon name={KIND_SIGNS[kinds[i]!]!.icon} size={14} />{/if}</span>
    <span class="lvl"><i bind:this={bars[kind][i]}></i></span>
  </button>
{/snippet}
{#snippet big(kind: Kind, title: string, none: string)}
  <button class="big" class:on={hearsOnly(kind)} aria-pressed={hearsOnly(kind)} aria-label="Only {title.toLowerCase()}" disabled={!ready || !onlyMask(kind)} onclick={() => hearOnly(kind)}>
    <Icon name={kind === "speakers" ? "volume" : "cube"} size={20} /><span>{title}{#if none}<small>{none}</small>{/if}</span>
  </button>
{/snippet}
{#snippet places(title: string, list: number[])}
  <button class="sub" disabled={!ready} aria-label="Only the {title.toLowerCase()} speakers" onclick={(e) => hearGroup("speakers", maskOf(list), e.shiftKey || e.ctrlKey || e.metaKey)}>{title}</button>
  <div class="grid" role="group" aria-label="{title} speakers">{#each list as c, k (k)}{#if c < 0}<span></span>{:else}{@render part("speakers", c)}{/if}{/each}</div>
{/snippet}
<div class="body" class:solo={!!now}>
  <Scroll>
    <div class="in">
      <div class="several"><span>{ready ? "Pick several" : "Play the song first"}</span><Switch label="Pick several" checked={isolation.several} disabled={!ready} onchange={(v) => (isolation.several = v)} /></div>
      {@render big("speakers", "Speakers", "")}
      {@render places("Floor", FLOOR)}
      {@render places("Ceiling", CEILING)}
      <div class="gap"></div>
      {@render big("objects", "Objects", monitor.known && !monitor.loose ? "All of them sit on a speaker so far" : "")}
      {#if groups.length}
        <div class="kinds" role="group" aria-label="Kinds of sound">
          {#each groups as k (k)}
            {@const on = hearsKind(k, kindMask(kinds, k) & sounding)}
            <button class="part kind" class:on aria-pressed={on} disabled={!ready} onclick={(e) => hearKind(k, kinds, sounding, e.shiftKey || e.ctrlKey || e.metaKey)}>
              <Icon name={KIND_SIGNS[k]!.icon} size={16} /><span>{KIND_SIGNS[k]!.name}</span>
            </button>
          {/each}
        </div>
      {/if}
      {#if objects.length}<div class="grid four" role="group" aria-label="Objects">{#each objects as i (i)}{@render part("objects", i)}{/each}</div>
      {:else if monitor.error || !monitor.known}<p>{monitor.error ?? "Reading the song…"}</p>{/if}
    </div>
  </Scroll>
</div>
<style>
  .body { flex: 1; min-height: 0; display: flex; }
  .in { padding: 10px 14px 24px; }
  .several { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; font-size: 13px; line-height: 20px; color: var(--text2); }
  .big { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 52px; margin-bottom: 10px; padding: 8px 14px; border: 1px solid var(--control-border); border-radius: 8px; background: var(--bg2); font-size: 18px; line-height: 22px; font-weight: 600; text-align: left; }
  .big small { display: block; font-size: 12px; line-height: 16px; font-weight: 400; color: var(--text2); }
  .big:hover:not(:disabled, .on) { border-color: var(--control-border-hover); background: var(--nav-hover); }
  .big.on { border-color: var(--primary); background: var(--primary); color: var(--primary-text); }
  .big:disabled { color: var(--text2); }
  .sub { display: block; margin: 0 -4px 4px; padding: 0 4px; border-radius: 4px; font-size: 13px; line-height: 22px; color: var(--text2); }
  .grid + .sub { margin-top: 10px; }
  .sub:hover:not(:disabled) { background: var(--nav-hover); color: var(--text); }
  .gap { height: 24px; }
  .grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
  .four { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .part { display: flex; flex-direction: column; justify-content: space-between; height: 44px; padding: 8px 8px 7px; border: 1px solid var(--control-border); border-radius: 6px; font-size: 13px; line-height: 18px; font-weight: 600; text-align: left; color: var(--text); transition: opacity .15s; }
  .part:not(.kind) > span:first-child { display: flex; align-items: center; justify-content: space-between; }
  .part > .word { display: block; margin-right: -4px; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .part :global(.icon) { color: var(--text2); }
  .kinds { display: flex; flex-wrap: wrap; gap: 3px; margin: 0 -4px 10px; }
  .kind { flex: auto; align-items: center; gap: 2px; padding: 5px 1px 4px; font-size: 11px; line-height: 14px; font-weight: 400; }
  .part:hover:not(:disabled, .on) { border-color: var(--control-border-hover); background: var(--nav-hover); }
  .solo .part:not(.on):not(:hover):not(:focus-visible) { opacity: .5; }
  .part.on { border-color: var(--toggled); background: #3766ad40; }
  .body .part:disabled { opacity: .4; }
  .lvl { height: 3px; border-radius: 2px; overflow: hidden; background: var(--border); }
  .lvl i { display: block; height: 100%; background: var(--text2); border-radius: 2px; transform: scaleX(0); transform-origin: left; }
  p { margin: 0; font-size: 13px; color: var(--text2); }
</style>
