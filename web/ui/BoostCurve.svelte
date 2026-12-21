<script lang="ts">
  // What the volume boost adds at a volume, as a picture: the frequency range from left to right, bass in orange and treble in green, the
  // app's own colours for the two. Drawn from the real math (shared/math.ts), so it shows what will be heard. Used by the home page and the setup.
  import { DEFAULT_SETTINGS, PLAYER_MIN_DB } from "../../shared/defaults";
  import { combinedResponseDb, computeLevel, logFreqs, unreadSystemDb } from "../../shared/math";
  import { posToDb } from "../../shared/taper";

  let { volume, amount = 1, height = 200 }: { volume: number; /** slider position 0..1 */ amount?: number; height?: number } = $props();
  const id = $props.id();
  const W = 1000, TOP = 16, F = logFreqs(120, 20, 20000), MAX = 15; // dB at the top edge: the most the default boost can reach
  const base = 0.9;
  const ys = $derived.by(() => {
    const s = { ...DEFAULT_SETTINGS, fixedEnabled: false, boostAmount: amount, playerVolumeDb: posToDb(volume, PLAYER_MIN_DB, 0) };
    const r = computeLevel({ settings: s, windowsVolumeDb: unreadSystemDb(s), track: { trackGainDb: 0 }, sampleRate: 48000 });
    return combinedResponseDb(r.groups.flatMap((g) => g.filters), F, 48000);
  });
  const y = (db: number) => height * base - (db / MAX) * (height * base - TOP);
  const line = $derived(ys.map((v, i) => `${i ? "L" : "M"}${((i / (F.length - 1)) * W).toFixed(1)} ${y(v).toFixed(1)}`).join(""));
</script>

<svg viewBox="0 0 {W} {height}" preserveAspectRatio="none" style:height="{height}px" role="img" aria-label="What Dreepy adds at {Math.round(volume * 100)}% volume: more bass and treble the quieter it is">
  <defs>
    <linearGradient id="{id}-c" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#d9a066" /><stop offset=".36" stop-color="#d9a066" /><stop offset=".62" stop-color="#7fb8c4" /><stop offset="1" stop-color="#7fb8c4" /></linearGradient>
  </defs>
  <path d="{line}L{W} {y(0)}L0 {y(0)}Z" fill="url(#{id}-c)" opacity=".22" />
  <line x1="0" x2={W} y1={y(0)} y2={y(0)} class="zero" />
  <path d={line} fill="none" stroke="url(#{id}-c)" class="top" />
</svg>

<style>
  svg { display: block; width: 100%; }
  .zero { stroke: var(--control-border); vector-effect: non-scaling-stroke; }
  .top { stroke-width: 2.5px; vector-effect: non-scaling-stroke; stroke-linejoin: round; }
</style>
