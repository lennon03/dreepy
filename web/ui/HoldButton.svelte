<script lang="ts">
  // Held with the mouse, a finger, Space or Enter (core/original.svelte.ts). Use it only where the player's chain is what is heard.
  import { onDestroy } from "svelte";
  import { hold, original, release } from "../core/original.svelte";

  function down(e: PointerEvent) { if (e.button === 0) hold(); }
  function key(e: KeyboardEvent) {
    if (e.key !== " " && e.key !== "Enter") return;
    e.preventDefault();
    e.stopPropagation(); // Space is not play / pause here
    if (!e.repeat) hold();
  }
  onDestroy(release);
</script>

<button class="hold" class:on={original.held} aria-pressed={original.held} onpointerdown={down} onkeydown={key} onblur={release}
  oncontextmenu={(e) => e.preventDefault()}>{original.held ? "Original" : "Hold for original"}</button>

<style>
  .hold { display: flex; align-items: center; justify-content: center; width: 100%; height: 44px; border-radius: 9px; background: var(--bg3); font-size: 15px; font-weight: 500; touch-action: none; user-select: none; -webkit-touch-callout: none; }
  .hold:hover { background: var(--secondary-hover); }
  .hold.on, .hold.on:hover { background: var(--text); color: var(--frame); }
</style>
