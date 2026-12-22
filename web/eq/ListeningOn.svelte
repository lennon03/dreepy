<script lang="ts">
  // "Listening on": the one picker of the Sound page. Today its entries are the gear profiles; delete, curves and the gear's numbers are
  // on the Volume page under Advanced. Self-contained, so it can become the picker of a profile that holds more.
  import { addGear, switchGear } from "../../shared/profiles";
  import { app, player } from "../core";
  import Icon from "../player/ui/Icon.svelte";
  import { foldCap } from "./util";

  const s = $derived(app.settings);
  const active = $derived(s.gearProfiles.find((p) => p.id === s.gearProfileId));
  let naming = $state(false);
  const focus = (n: HTMLInputElement) => { n.focus(); n.select(); };

  function pick(e: Event) {
    const el = e.currentTarget as HTMLSelectElement;
    if (el.value === "+") {
      el.value = s.gearProfileId;
      foldCap();
      const before = s.gearProfiles.length;
      addGear(s, "g" + Date.now().toString(36));
      naming = s.gearProfiles.length > before;
      return;
    }
    foldCap(); // the volume cap lets go when the gear changes: the cut is folded into the player volume first
    player.boostOverride = null;
    switchGear(s, el.value);
  }
  function rename(v: string) {
    if (active && v.trim()) active.name = v.trim();
    naming = false;
  }
</script>

<div class="on">
  <Icon name="headphones" size={20} />
  <span class="t">Listening on</span>
  {#if naming}
    <input use:focus class="input pick" aria-label="Name" maxlength="100" value={active?.name ?? ""} onblur={(e) => rename(e.currentTarget.value)}
      onkeydown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); else if (e.key === "Escape") { e.preventDefault(); naming = false; } }} />
  {:else}
    <select class="input pick" aria-label="Listening on" value={s.gearProfileId} onchange={pick}><button><selectedcontent></selectedcontent></button>
      {#each s.gearProfiles as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
      <option value="+">Add…</option>
    </select>
  {/if}
</div>

<style>
  .on { display: flex; align-items: center; gap: 14px; min-height: 56px; padding: 10px 16px; }
  .on > :global(.icon) { color: var(--text2); }
  .t { flex: 1; min-width: 0; font-weight: 500; }
  .pick { width: auto; max-width: 190px; min-width: 0; min-height: 36px; font-weight: 500; }
  input.pick { width: 190px; }
</style>
