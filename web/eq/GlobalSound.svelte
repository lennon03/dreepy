<script lang="ts">
  // All system sound (docs/next/GLOBAL.md), the desktop app's page: the helper puts Dreepy's gain and EQ on everything the computer plays,
  // through Equalizer APO (Windows) or EasyEffects (Linux). The audio never passes through Dreepy. While it is active the player's own chain is neutral.
  // The web version has the same rows inside Settings, Mode.
  import { pollGlobal } from "../core/global.svelte";
  import { helper } from "../core/helper.svelte";
  import GlobalRows from "./GlobalRows.svelte";
  import { where } from "./globalText";

  $effect(() => {
    helper.connected; // ask again as soon as the helper comes or goes
    return pollGlobal();
  });
</script>

<section class="set-sec">
  <div class="set-sec-hd"><h3 class="sec-title">All system sound</h3></div>
  <p class="sec-sub">Puts your gain, EQ and volume boost on everything the computer plays, not only this player. The sound does not pass through Dreepy: it is set in {where}.</p>
  <div class="set-card"><GlobalRows /></div>
</section>
