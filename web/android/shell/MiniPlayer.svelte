<script lang="ts">
  // The player at the foot of the screen: cover, title, artist, play / pause, next and a progress line. A tap opens what `onopen`
  // opens; the parent handles the swipe.
  import { player } from "../../core";
  import Art from "../../player/ui/Art.svelte";
  import Icon from "../../player/ui/Icon.svelte";
  let { onopen, label }: { onopen: () => void; label: string } = $props();
  const t = $derived(player.current);
  const part = $derived(t ? Math.min(1, player.timeSec / (player.durationSec || t.durationSec || 1)) : 0);
</script>
{#if t}
  <div class="mini">
    <button class="what" aria-label={label} onclick={onopen}>
      <span class="cover"><Art id={t.hasArt ? t.id : null} size={44} radius={6} /></span>
      <span class="tx"><span class="ellipsis b">{t.title}</span><span class="ellipsis a">{player.gaining ? "Measuring loudness…" : t.artist}</span></span>
    </button>
    <button class="ctl press" aria-label={player.playing ? "Pause" : "Play"} onclick={() => player.toggle()}><Icon name={player.playing ? "player-pause" : "player-play"} size={22} /></button>
    <button class="ctl press" aria-label="Next track" onclick={() => player.next()}><Icon name="player-track-next" size={22} /></button>
    <span class="progress"><span style:transform="scaleX({part})"></span></span>
  </div>
{/if}
<style>
  .mini { position: relative; display: flex; align-items: center; gap: 4px; height: 64px; padding: 0 8px 2px 12px; background: var(--surface, var(--bg1)); touch-action: none; }
  .what { flex: 1; min-width: 0; display: flex; align-items: center; gap: 12px; height: 100%; }
  .cover { flex: none; width: 44px; height: 44px; }
  .tx { min-width: 0; display: flex; flex-direction: column; font-size: 14px; line-height: 18px; }
  .b { font-weight: 700; }
  .a { color: var(--text2); font-size: 13px; }
  .ctl { flex: none; display: flex; align-items: center; justify-content: center; width: 48px; height: 48px; border-radius: 8px; }
  .progress { position: absolute; left: 0; right: 0; bottom: 0; height: 2px; background: var(--track); }
  .progress span { display: block; height: 100%; background: var(--primary); transform-origin: left; }
</style>
