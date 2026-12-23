<script lang="ts">
  // The floating player above the tab bar: cover, title, artist, play / pause, next. A tap opens what `onopen` opens; the parent
  // handles the swipe.
  import { player } from "../../core";
  import Art from "../../player/ui/Art.svelte";
  import Icon from "../../player/ui/Icon.svelte";
  let { onopen, label }: { onopen: () => void; label: string } = $props();
  const t = $derived(player.current);
</script>
{#if t}
  <div class="mini glass float">
    <button class="what" aria-label={label} onclick={onopen}>
      <span class="cover"><Art id={t.hasArt ? t.id : null} size={40} radius={8} /></span>
      <span class="tx"><span class="ellipsis b">{t.title}</span><span class="ellipsis a">{player.gaining ? "Measuring loudness…" : t.artist}</span></span>
    </button>
    <button class="ctl press" aria-label={player.playing ? "Pause" : "Play"} onclick={() => player.toggle()}><Icon name={player.playing ? "player-pause" : "player-play"} size={24} /></button>
    <button class="ctl press" aria-label="Next track" onclick={() => player.next()}><Icon name="player-track-next" size={26} /></button>
  </div>
{/if}
<style>
  .mini { display: flex; align-items: center; gap: 2px; height: 58px; padding: 0 10px 0 9px; border-radius: 29px; touch-action: none; }
  .what { flex: 1; min-width: 0; display: flex; align-items: center; gap: 12px; height: 100%; }
  .cover { flex: none; width: 40px; height: 40px; }
  .tx { min-width: 0; display: flex; flex-direction: column; font-size: 14px; line-height: 18px; }
  .b { font-weight: 600; }
  .a { color: #ffffffb8; font-size: 13px; }
  .ctl { flex: none; display: flex; align-items: center; justify-content: center; width: 44px; height: 48px; border-radius: 22px; }
</style>
