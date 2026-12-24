<script lang="ts">
  // A row of the phone's lists: cover (or a symbol, or the track's number), title, subtitle, a more button. Holding the row opens the same menu.
  import type { Snippet } from "svelte";
  import Art from "../../player/ui/Art.svelte";
  import Icon from "../../player/ui/Icon.svelte";
  import type { IconName } from "../../player/ui/icons";
  let { art = null, icon, number, round = false, title, sub = "", current = false, dim = false, picked = false, onpick, onmore, badge, end }: {
    art?: number | null; icon?: IconName; number?: number; round?: boolean; title: string; sub?: string; current?: boolean; dim?: boolean; /** Selected. */ picked?: boolean;
    onpick: () => void; onmore?: (e: MouseEvent) => void; badge?: Snippet; end?: Snippet;
  } = $props();
</script>
<div class="row press" class:current class:dim class:picked role="button" tabindex="0" onclick={onpick} onkeydown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) onpick(); }}
  oncontextmenu={(e) => { e.preventDefault(); onmore?.(e); }}>
  <span class="cover" class:round>{#if number !== undefined}<span class="symbol number">{number}</span>{:else if icon}<span class="symbol"><Icon name={icon} size={20} /></span>{:else}<Art id={art} size={48} radius={round ? 24 : 6} />{/if}
    {#if current}<span class="playing" style:border-radius={round ? "50%" : "6px"}><Icon name="volume" size={20} /></span>{/if}</span>
  <span class="tx"><span class="ellipsis t">{title}</span>{#if sub || badge}<span class="s">{@render badge?.()}<span class="ellipsis">{sub}</span></span>{/if}</span>
  {#if end}{@render end()}
  {:else if onmore}<button class="more press" aria-label="More for {title}" onclick={(e) => { e.stopPropagation(); onmore(e); }}><Icon name="dots-vertical" size={20} /></button>{/if}
</div>
<style>
  .row { display: flex; align-items: center; gap: 14px; height: 64px; padding: 0 6px 0 16px; }
  .row:active { background: var(--row-hover); }
  .current { background: var(--row-current); }
  .current .t { color: var(--toggled); }
  .dim { opacity: .5; }
  .picked { background: #4da3ff2e; }
  .cover { flex: none; position: relative; width: 48px; height: 48px; }
  .symbol { display: flex; align-items: center; justify-content: center; width: 48px; height: 48px; border-radius: 6px; background: var(--art-bg); color: var(--text2); }
  .number { font-size: 16px; }
  .current .number { visibility: hidden; }
  .current .number + .playing { background: var(--art-bg); color: var(--toggled); }
  .round .symbol { border-radius: 50%; }
  .playing { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: #0000008a; color: var(--text); }
  .tx { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .t { font-size: 15px; font-weight: 600; line-height: 20px; }
  .s { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: 13px; line-height: 18px; color: var(--text2); }
  .s > :global(.spatial) { margin: 0; }
  .more { flex: none; display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; border-radius: 8px; color: var(--text2); }
</style>
