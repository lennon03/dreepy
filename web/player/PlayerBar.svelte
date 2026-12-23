<script lang="ts">
  // controls.rs: song, play buttons with scrubber, volume and panels
  import { PLAYER_MIN_DB } from "../../shared/defaults";
  import { dbToPos, posToDb } from "../../shared/taper";
  import { app, player } from "../core";
  import { bit, bitLabel } from "../core/output.svelte";
  import { GAIN_MODES, gainModeOf, setGainMode } from "../../shared/gain";
  import { features } from "../core/platform";
  import { usesSystemVolume } from "../core/mode.svelte";
  import { systemDb } from "../eq/gain.svelte";
  import { fmtLevel, fmtPlayerVolume, foldCap } from "../eq/util";
  import { goArtist, toggleLike } from "./actions";
  import { albumKeyOf, lib } from "./library.svelte";
  import { fmtTime, nav, type Menu } from "./nav.svelte";
  import GainGauges from "./GainGauges.svelte";
  import Art from "./ui/Art.svelte";
  import Handle from "./ui/Handle.svelte";
  import Icon from "./ui/Icon.svelte";
  import Slider from "./ui/Slider.svelte";
  import { heard, hearAll } from "./spatial/isolate.svelte";
  import SpatialBadge from "./ui/SpatialBadge.svelte";
  import { tip } from "./ui/tip.svelte";

  const t = $derived(player.current);
  const liked = $derived(!!t && lib.liked.has(t.id));
  const dur = $derived(player.durationSec || t?.durationSec || 0);
  let scrub = $state<number | null>(null);
  const pos = $derived(Math.min(scrub ?? player.timeSec, dur || Infinity));
  function release() { if (scrub !== null) { player.seek(scrub); scrub = null; } }

  // Evenly spread in perceived loudness (shared/taper.ts), so most of the slider is the range in use; the bottom is mute.
  const db = $derived(app.settings.playerVolumeDb);
  const muted = $derived(db <= PLAYER_MIN_DB);
  let before = -40;
  // bit-perfect: the helper plays at full level, so Dreepy's volume does nothing
  const direct = $derived(bit.using);
  const format = $derived(bitLabel());
  const toBit = () => { nav.main.page = "where"; nav.openTab("main"); };
  function setDb(v: number) {
    if (direct || !Number.isFinite(v)) return;
    v = Math.min(0, Math.max(PLAYER_MIN_DB, v));
    if (v > PLAYER_MIN_DB) before = v;
    app.settings.playerVolumeDb = v;
  }
  function mute() {
    if (direct) return;
    if (muted) setDb(before);
    else { before = db; app.settings.playerVolumeDb = PLAYER_MIN_DB; }
  }
  const dbText = $derived(direct ? "Set the volume on your DAC or amplifier" : muted ? "Muted" : fmtPlayerVolume(db));
  const win = $derived(app.windowsVolume);
  let volHover = $state(false);
  let volEl = $state<HTMLDivElement>();
  const tipX = $derived.by(() => { volHover; const r = volEl?.getBoundingClientRect(); return r ? r.left + r.width / 2 : 0; });
  const wheel = (n: HTMLElement) => {
    const f = (e: WheelEvent) => { e.preventDefault(); setDb(db + (e.deltaY < 0 ? 1 : -1)); };
    n.addEventListener("wheel", f, { passive: false });
    return { destroy: () => n.removeEventListener("wheel", f) };
  };

  // Gain modes: the preamp as High / Mid / Low, or the custom value set under Headphones & volume.
  const gainMode = $derived(gainModeOf(app.settings, systemDb()));
  const gainLabel = $derived(GAIN_MODES.find((m) => m.id === gainMode)?.label ?? `${app.settings.preampDb.toFixed(1)} dB`);
  const gains: Menu = $derived([
    ...GAIN_MODES.map((m) => ({ label: m.label, checked: gainMode === m.id, run: () => { foldCap(); setGainMode(app.settings, m.id, systemDb()); } })),
    "sep" as const,
    { label: gainMode === "custom" ? `Custom: ${app.settings.preampDb.toFixed(1)} dB` : "Custom…", checked: gainMode === "custom", run: () => { nav.main.page = "gear"; nav.openTab("main"); } },
  ]);

  const part = $derived(t ? player.measured[t.id] : undefined);
  let preview = $state(false);
  const rep = $derived(player.repeat);
  const repeats: Menu = $derived([
    { label: "Off", checked: rep === "off", run: () => (player.repeat = "off") },
    { label: "Repeat", checked: rep === "all", run: () => (player.repeat = "all") },
    { label: "Repeat One", checked: rep === "one", run: () => (player.repeat = "one") },
  ]);

  // The limit is edited under Headphones & volume.
  const changeLimit = () => { nav.main.page = "gear"; nav.openTab("main"); };
</script>
<!-- over the volume limit the sound is cut: say why, where the person is -->
{#if app.overWarning !== null && !direct}
  <div class="panel cut" role="alert"><Icon name="alert-triangle" size={16} /><span>Silent: the system volume is {app.overWarning}%, over your limit of {app.settings.volumeWarnPercent}%.</span><button class="btn" onclick={changeLimit}>Change limit</button></div>
{/if}
<footer>
  <div class="panel left" style:width="{nav.ui.size.left}px">
    {#if t}
      <button class="cover" aria-label="Go to album" onclick={() => nav.go({ kind: "album", key: albumKeyOf(t) })} onpointerenter={() => (preview = t.hasArt)} onpointerleave={() => (preview = false)}><Art id={t.hasArt ? t.id : null} size={36} radius={4} /></button>
      <div class="tx"><div class="title-line"><div class="ellipsis b">{t.title}</div>{#if t.spatial}<SpatialBadge on={nav.view.kind === "spatial" && !nav.settings} onclick={() => nav.toggleSpatial()} />{/if}</div>{#if player.gaining}<span class="ellipsis ar">Measuring loudness…</span>{:else}<div class="sub"><button class="ellipsis ar" onclick={() => goArtist(t)}>{t.artist}</button>{#if heard()}<button class="alone" aria-label="Isolated: {heard()}. Hear all" onclick={hearAll} use:tip={"Hear all"}><span class="ellipsis">{heard()}</span><Icon name="x" size={12} /></button>{/if}{#if part !== undefined}<span class="pct" use:tip={"Measuring the loudness of this song"}>{Math.round(part * 100)}%</span>{/if}</div>{/if}</div>
      <button class="star" class:liked onclick={() => toggleLike([t.id])} use:tip={liked ? "Unlike" : "Like"}><Icon name={liked ? "star-filled" : "star"} size={14} /></button>
    {/if}
  </div>
  <Handle panel="left" side="left" />
  <div class="panel mid">
    <div class="times">
      <span class="pos">{fmtTime(pos, true)}</span><span class="dur">{fmtTime(dur, true)}</span>
      <div class="ctl">
        <button class="sm" class:on={player.shuffle} aria-pressed={player.shuffle} onclick={() => (player.shuffle = !player.shuffle)} use:tip={"Shuffle"}><Icon name="arrows-shuffle" size={14} /></button>
        <button class="pb" style="width:30px" disabled={!t} onclick={() => player.prev()} use:tip={"Previous Track"}><Icon name="player-track-prev" /></button>
        <button class="pb" style="width:32px" disabled={!t} onclick={() => player.toggle()} use:tip={player.playing ? "Pause" : "Play"}><Icon name={player.playing ? "player-pause" : "player-play"} /></button>
        <button class="pb" style="width:30px" disabled={!t} onclick={() => player.next()} use:tip={"Next Track"}><Icon name="player-track-next" /></button>
        <button class="sm" class:on={rep === "all"} class:one={rep === "one"} onclick={() => (player.repeat = rep === "off" ? "all" : rep === "all" ? "one" : "off")}
          oncontextmenu={(e) => nav.openMenu(e, repeats)} use:tip={rep === "off" ? "Repeat: Off" : rep === "all" ? "Repeat" : "Repeat One"}><Icon name={rep === "one" ? "repeat-once" : "repeat"} size={14} /></button>
      </div>
      <span class="rem">-{fmtTime(Math.max(0, Math.floor(dur) - Math.floor(pos)), true)}</span>
    </div>
    <Slider label="Position" text={fmtTime(pos)} value={pos} max={dur || 1} step={0.1} disabled={!t} oninput={(v) => (scrub = v)} onrelease={release} />
  </div>
  <Handle panel="right" side="right" />
  <div class="panel right" style:width="{nav.ui.size.right + 140}px">
    <div class="in">
      {#if format}<button class="gain" class:good={format.good} onclick={toBit} use:tip={format.long}>{format.short}</button>{/if}
      {#if !direct}<button class="gain" data-tour="gain" onclick={(e) => nav.openMenuAt(e, gains)} use:tip={"Gain"}>{gainLabel}</button>{/if}
      <button class="sq" onclick={mute} disabled={direct} use:tip={muted ? "Unmute" : "Mute"}><Icon name={muted ? "volume-off" : "volume"} size={16} /></button>
      <div class="vol" class:off={direct} data-tour="volume" bind:this={volEl} use:wheel role="presentation" onpointerenter={() => (volHover = true)} onpointerleave={() => (volHover = false)}>
        <Slider label="Player volume" text={dbText} value={direct ? 1 : dbToPos(db, PLAYER_MIN_DB, 0)} disabled={direct} min={0} max={1} step={0.005} oninput={(p) => setDb(posToDb(p, PLAYER_MIN_DB, 0))} />
      </div>
      <button class="sq" data-tour="library" onclick={() => nav.toggleTab("library")} use:tip={"Library"}><Icon name="books" size={16} /></button>
      <button class="sq" data-tour="equalizer" class:on={app.settings.eqEnabled} onclick={() => nav.toggleTab("equalizer")} use:tip={"Volume boost and equalizer"}><Icon name="adjustments" size={16} /></button>
      <button class="sq" data-tour="settings" onclick={() => nav.toggleTab("main")} use:tip={"Sound settings"}><Icon name="settings" size={16} /></button>
      <div class="div"></div>
      {#if t}<button class="sq" class:cube={t.spatial} class:on={nav.view.kind === "spatial" && !nav.settings} aria-pressed={nav.view.kind === "spatial" && !nav.settings} onclick={() => nav.toggleSpatial()} use:tip={"Visualiser"}><Icon name="cube" size={16} /></button>{/if}
      <button class="sq" class:on={nav.panel === "lyrics"} aria-pressed={nav.panel === "lyrics"} onclick={() => nav.togglePanel("lyrics")} use:tip={"Lyrics"}><Icon name="microphone-2" size={16} /></button>
      <button class="sq" class:on={nav.panel === "queue"} aria-pressed={nav.panel === "queue"} onclick={() => nav.togglePanel("queue")} use:tip={"Queue"}><Icon name="menu-2" size={16} /></button>
      <GainGauges />
    </div>
  </div>
</footer>
{#if volHover}
  <div class="elev tipbox vt" style:left="{tipX}px">{dbText}{#if !direct}<br />{#if features.systemVolume}Gain {gainLabel}, preamp {app.settings.preampDb.toFixed(1)} dB<br />{/if}{#if usesSystemVolume()}{win.available ? `System ${Math.round(win.scalar * 100)}%${win.muted ? ", muted" : ""}` : "System volume unavailable"}{/if}{#if app.settings.markers.length}<br />Level {fmtLevel(app.live.levelDb)}{app.live.capCutDb < 0 ? " (capped at the system volume warning)" : ""}{/if}{/if}</div>
{/if}
{#if preview && t}<div class="big"><Art id={t.id} size={256} radius={10} /></div>{/if}
<style>
  footer { flex: none; display: flex; height: 60px; }
  .cut { flex: none; display: flex; align-items: center; justify-content: center; gap: 8px; padding: 6px 12px; font-size: 14px; line-height: 18px; }
  .cut > :global(.icon) { flex: none; color: var(--error); }
  .left { flex: 0 10 auto; min-width: 120px; display: flex; gap: 10px; padding: 12px 12px 6px; }
  .cover { flex: none; height: 36px; }
  .tx { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 2px; font-size: 15px; line-height: 18px; margin-top: -1px; }
  .tx > * { max-width: 100%; }
  .b { font-weight: 700; }
  .title-line { display: flex; align-items: center; min-width: 0; }
  .ar { font-size: 14px; color: var(--text2); }
  .sub { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
  .alone { flex: none; max-width: 75%; display: flex; align-items: center; gap: 4px; padding: 0 4px 0 6px; border-radius: 4px; background: #3766ad40; font-size: 12px; line-height: 18px; color: var(--text); }
  .alone:hover { background: #3766ad73; }
  .pct { flex: none; font-size: 12px; color: var(--text2); font-variant-numeric: tabular-nums; }
  @media (max-width: 1000px) { .cube { display: none; } } /* no room for it: the Spatial mark next to the title does the same */
  .star { flex: none; margin: 6px 0 auto; padding: 5px; border-radius: 4px; color: var(--text2); }
  .star:hover { background: var(--nav-hover); }
  .star.liked { color: var(--primary); }

  .mid { flex: 1 0 330px; min-width: 0; padding: 0 13px; font-size: 15px; line-height: 16px; font-weight: 600; container-type: inline-size; }
  .times { position: relative; display: flex; align-items: center; height: 30px; margin: 6px 0; }
  .pos { margin-right: 6px; }
  .dur { padding-left: 6px; border-left: 2px solid #4b5563; color: #cbd5e1; }
  @media (max-width: 900px) { .mid { flex-basis: 250px; } .right { min-width: 410px; } } /* the right buttons need their room at 800 px: the middle gives it */
  .rem { margin-left: auto; }
  .ctl { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: 2px; pointer-events: none; }
  .ctl button { pointer-events: auto; display: flex; align-items: center; justify-content: center; }
  .sm { width: 28px; height: 28px; margin: 0 4px; border-radius: 6px; }
  .sm:first-child { margin-left: 0; } .sm:last-child { margin-right: 0; }
  .pb { height: 28px; border-radius: 6px; border: 1px solid transparent; }
  /* the buttons sit over the times: what no longer fits beside them goes */
  @container (max-width: 400px) { .dur { display: none; } }
  @container (max-width: 300px) { .rem { display: none; } .ctl { justify-content: flex-end; } }
  .sm:hover, .pb:hover, .sq:hover { background: var(--nav-hover); }
  .sm:active, .pb:active, .sq:active { background: var(--pb-active); }
  .pb:disabled { background: none; }
  .on { color: var(--toggled); }
  .one { color: var(--repeat-one); }

  .right { flex: 0 1 auto; min-width: 390px; display: flex; }
  .in { display: flex; align-items: center; gap: 3px; width: 100%; padding: 0 12px; }
  .sq { flex: none; display: flex; align-items: center; justify-content: center; width: 28px; height: 28px; border-radius: 6px; }
  .gain { flex: none; height: 28px; padding: 0 6px; border-radius: 6px; font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--text2); white-space: nowrap; }
  .gain:hover { background: var(--nav-hover); color: var(--text); }
  .vol.off { opacity: .4; }
  .gain.good { color: var(--good); }
  .vol { flex: 1; min-width: 60px; }
  .div { flex: none; width: 1px; height: 24px; background: var(--border); }
  .vt { position: fixed; bottom: 48px; z-index: 80; transform: translateX(-50%); max-width: none; text-align: center; line-height: 20px; white-space: nowrap; }
  .big { position: fixed; left: 12px; bottom: 72px; z-index: 80; pointer-events: none; border-radius: 10px; box-shadow: var(--shadow-md); }
  /* a phone: the three parts under each other */
  @media (max-width: 700px) {
    footer { flex-direction: column; height: auto; border-radius: 8px; background: var(--bg1); }
    footer > :global(.h) { display: none; }
    footer > .panel { flex: none; width: 100% !important; min-width: 0; }
    .left:empty { display: none; }
    .left { padding: 10px 12px 0; }
    .mid { padding-bottom: 4px; }
    .right { height: 44px; }
    .in { gap: 6px; }
  }
</style>
