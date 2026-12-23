<script lang="ts">
  // Library settings in the app: the way to the Sync screen (in the website's "Sync with phone" place).
  import Icon from "../../player/ui/Icon.svelte";
  import { ui } from "./state.svelte";
</script>
<section class="set-sec">
  <div class="set-sec-hd"><h3 class="sec-title">Sync</h3></div>
  <div class="set-card">
    <div class="lab set-row">
      <div class="t">Sync with a computer<small>Songs, playlists and likes over your Wi-Fi</small></div>
      <button class="btn press" onclick={() => (ui.sync = true)}><Icon name="refresh" size={14} />Open</button>
    </div>
  </div>
</section>
