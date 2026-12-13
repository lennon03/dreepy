<script lang="ts">
  // The user's volume markers, found with their own music or the built-in test song.
  // The loudest one is the volume cap. Markers show in the preview and can be used for Flat at and Full at.
  import { onDestroy } from "svelte";
  import { DEFAULT_MARKERS, PLAYER_MIN_DB, ZERO_MARKER } from "../../shared/defaults";
  import { capDb, gearName, percentRange, sortedMarkers } from "../../shared/math";
  import { app, player } from "../core";
  import { nav } from "../player/nav.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import Seg from "../player/ui/Seg.svelte";
  import LevelSlider from "./LevelSlider.svelte";
  import NumInput from "./NumInput.svelte";
  import { remove } from "./remove";
  import { bounds as bound, clamp, fmt, fmtLevel, HIGH, LOW, marksOf, setMarkers } from "./util";

  const START_DB = -50, MAX_MARKERS = 20;
  let measuring = $state<string | null>(null); // id of the marker being measured
  let before: number | null = null;

  const live = $derived(app.live);
  const s = $derived(app.settings);
  const list = $derived(marksOf(s.markers)); // quietest first, with colours
  const cap = $derived(capDb(s.markers));
  const percent = $derived(percentRange(s.markers) !== null);
  const showPct = $derived(percent && s.levelUnit === "percent");
  const mark = $derived(list.find((m) => m.id === measuring));
  const bounds = (id: string) => bound(s.markers, id);
  const limits = $derived(measuring ? bounds(measuring) : [0, 0]);
  const win = $derived(app.windowsVolume);
  const vol = $derived(s.playerVolumeDb);
  const sounding = $derived(player.playing || player.testing); // nothing to mark in silence
  const isCap = $derived(!!mark && list.at(-1)?.id === mark.id);

  function start(id: string) {
    before = s.playerVolumeDb;
    s.playerVolumeDb = Math.min(before, START_DB); // never starts louder than it was
    measuring = id;
    player.measuring = true;
    if (!player.playing) void player.startTest(); // music that is already playing is used as it is
  }
  function end() {
    void player.stopTest();
    player.measuring = false;
    if (before !== null) s.playerVolumeDb = before;
    before = null;
    measuring = null;
  }
  // also runs when the tab changes or the settings window closes
  onDestroy(end);
  $effect(() => nav.stopWith(!!measuring, end)); // Escape cancels the measurement first (S4)

  function set(id: string, db: number) {
    const m = s.markers.find((x) => x.id === id);
    if (m) m.db = Math.round(db);
  }
  function take() {
    const id = measuring!;
    const [lo, hi] = bounds(id);
    set(id, clamp(Math.round(app.live.levelDb), lo, hi));
    end();
  }
  function rename(e: Event & { currentTarget: HTMLInputElement }, id: string) {
    const v = e.currentTarget.value.trim().slice(0, 40);
    const m = s.markers.find((x) => x.id === id);
    if (v && m) m.name = v;
    e.currentTarget.value = m?.name ?? "";
  }
  /** G1: undo toast or confirm (A/B picker), see remove.ts. Undo also gives Flat at and the groups' Full at their marker back. */
  function without(id: string) {
    const m = s.markers.find((x) => x.id === id);
    if (!m) return;
    remove({ done: `Marker "${m.name}" removed.`, title: "Remove marker", message: `Remove the marker "${m.name}"?`, run: () => {
      const i = s.markers.findIndex((x) => x.id === id), gear = s.gear;
      if (i < 0) return null;
      const item = s.markers[i]!;
      const flat = gear.flatAtMarker === id ? { flatAtMarker: id, flatAtDb: gear.flatAtDb } : null;
      const groups = [s.groups, ...s.profiles.map((p) => p.groups)].flat().filter((g) => g.fullAtMarker === id)
        .map((g) => ({ g, was: { fullAtMarker: id, fullAtDb: g.fullAtDb, fullAtLevelDb: g.fullAtLevelDb } }));
      setMarkers(s.markers.filter((x) => x.id !== id));
      const list = app.settings.markers; // setMarkers made a new list
      return {
        valid: () => app.settings.markers === list && list.length < MAX_MARKERS && !list.some((x) => x.id === id),
        undo: () => {
          list.splice(Math.min(i, list.length), 0, item);
          if (flat && app.settings.gear === gear) put(gear, flat);
          for (const { g, was } of groups) put(g, was);
        },
      };
    } });
  }
  const put = (o: object, v: Record<string, unknown>) => { for (const [k, x] of Object.entries(v)) { if (x === undefined) delete (o as Record<string, unknown>)[k]; else (o as Record<string, unknown>)[k] = x; } };
  function add() {
    if (s.markers.length >= MAX_MARKERS) return;
    const v = sortedMarkers(s.markers);
    let db = v.length ? v[0]!.db - 3 : 67; // below the quietest, when there is no room between them
    let widest = 2 - 1e-9;
    for (let i = 1; i < v.length; i++) if (v[i]!.db - v[i - 1]!.db > widest) { widest = v[i]!.db - v[i - 1]!.db; db = Math.round((v[i]!.db + v[i - 1]!.db) / 2); }
    let id = "m" + Date.now().toString(36);
    while (s.markers.some((m) => m.id === id)) id += "x";
    s.markers.push({ id, name: "New marker", db: Math.max(LOW, db) });
  }
  const ask = () => (nav.confirm = { title: "Default markers", message: "Replace your markers with the defaults?", label: "Replace", run: () => setMarkers(structuredClone(DEFAULT_MARKERS)) });
  const help = (name: string) => (isCap
    ? "Raise it slowly to the loudest you still enjoy and will ever allow, not the loudest possible. The player never goes past this."
    : measuring === ZERO_MARKER.id ? "Turn it down to where you can only just hear it."
    : `Set the volume to where you want "${name}".`);
</script>

{#if !measuring}
  <p class="sec-sub">The loudest marker caps the volume: the player never goes louder than it, so you cannot blast it by accident. Markers show in the preview and can be used for Flat at and Full at.</p>
  <div class="set-card">
    <div class="set-row">{#if cap !== null}Volume capped at {fmt(cap, 0)} dB. Now at {fmtLevel(live.levelDb)}.{:else}No markers, so the volume is not capped.{/if}</div>
    {#each list as m (m.id)}
      {@const [lo, hi] = bounds(m.id)}
      <div class="set-row marker">
        <i style:background={m.color}></i>
        <input class="input name" value={m.name} maxlength="40" aria-label="Marker name" style:color={m.color}
          onchange={(e) => rename(e, m.id)} onkeydown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
        {#if m.id === list.at(-1)?.id}<span class="muted small">volume cap</span>{/if}
        <span class="grow"></span>
        <NumInput value={m.db} min={lo} max={hi} step={1} decimals={0} onchange={(v) => set(m.id, v)} title={`${m.name}, dB`} />
        <span class="muted">dB{showPct ? ` · ${fmtLevel(m.db)}` : ""}</span>
        <button class="btn" onclick={() => start(m.id)}>Measure</button>
        <button class="btn minimal" aria-label={`Remove ${m.name}`} onclick={() => without(m.id)}><Icon name="trash" size={14} /></button>
      </div>
    {/each}
    <div class="set-row wrap">
      <button class="btn primary" disabled={s.markers.length >= MAX_MARKERS} onclick={add}><Icon name="plus" size={14} />Add marker</button>
      <button class="btn" onclick={ask}>Defaults</button>
      {#if percent}
        <span class="grow"></span>
        <span>Show levels as</span>
        <div class="unit"><Seg label="Show levels as" value={s.levelUnit} options={[{ id: "percent", label: "%" }, { id: "db", label: "dB" }]} onpick={(v) => (s.levelUnit = v)} /></div>
      {/if}
    </div>
    <div class="set-row wrap">
      <span>Graphs start below the quietest marker by</span>
      <NumInput value={s.lowMarginDb} min={0} max={40} step={1} decimals={0} onchange={(v) => (s.lowMarginDb = v)} title="Margin under the quietest marker, dB" />
      <span class="muted">dB</span>
    </div>
  </div>
  <p class="sec-sub">Measure again after changing the gear, DAC volume or {gearName(s.gear.kind) === "IEM" ? "IEM" : gearName(s.gear.kind).toLowerCase()}.</p>
{:else if mark}
  <div class="set-card pad">
    <p><b>{mark.name}{isCap ? " (volume cap)" : ""}.</b> {help(mark.name)}</p>
    <LevelSlider label="Test volume" value={vol} min={PLAYER_MIN_DB} max={0} step={1} text={vol <= PLAYER_MIN_DB ? "Muted" : `${fmt(vol, 0)} dB`}
      oninput={(v) => (s.playerVolumeDb = v)} />
    <p class="muted small">This is the player volume. System volume also counts{win.available ? ` (now ${Math.round(win.scalar * 100)}%)` : ""}: change it if the slider runs out, and lower the slider first.</p>
    {#if sounding && live.levelDb < limits[0]!}<p class="warn">Raise it {fmt(limits[0]! - live.levelDb, 1)} dB more: {isCap ? "the volume cap has to stay above the other markers" : `the lowest marker is ${LOW} dB`}.</p>{/if}
    {#if sounding && live.levelDb > limits[1]!}<p class="warn">Lower it {fmt(live.levelDb - limits[1]!, 1)} dB: {isCap ? `the highest is ${HIGH} dB` : "it has to be below the volume cap"}.</p>{/if}
    {#if !sounding}<p class="warn">Nothing is playing. Play your music from the bar below, or the test song.</p>{/if}
    <div class="row">
      <button class="btn primary" onclick={take} disabled={!sounding || vol <= PLAYER_MIN_DB || live.levelDb < limits[0]! || live.levelDb > limits[1]!}>This is {mark.name}</button>
      <button class="btn" onclick={() => void (player.testing ? player.stopTest() : player.startTest())}>{player.testing ? "Stop test song" : "Play test song"}</button>
      <button class="btn" onclick={end}>Cancel</button>
    </div>
  </div>
{/if}

<style>
  .pad p { margin: 0 0 8px; }
  .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 16px 0 0; }
  .set-row { gap: 8px; }
  .wrap { flex-wrap: wrap; }
  .unit { width: 120px; }
  .marker { padding-right: 8px; } /* the trash button's own padding makes up the 16 */
  .marker i { flex: none; width: 10px; height: 10px; border-radius: 50%; }
  .name { width: 192px; min-width: 0; font-weight: 600; }
  .grow { flex: 1; }
  .small { font-size: 12px; }
  .pad .small { margin: 8px 0 0; }
</style>
