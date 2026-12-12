<script lang="ts">
  // Pick, name, copy and delete EQ profiles.
  import { addProfile, MAX_PROFILES, removeProfile, switchProfile } from "../../shared/profiles";
  import { app, player } from "../core";
  import { nav } from "../player/nav.svelte";
  import Icon from "../player/ui/Icon.svelte";

  const s = $derived(app.settings);
  const active = $derived(s.profiles.find((p) => p.id === s.profileId));
  let renaming = $state(false);
  const focus = (n: HTMLInputElement) => { n.focus(); n.select(); };
  function rename(v: string) {
    if (active && v.trim()) active.name = v.trim();
    renaming = false;
  }

  function pick(id: string) { player.boostOverride = null; switchProfile(app.settings, id); }
  function remove() {
    nav.confirm = { title: "Delete profile", message: `Delete the profile "${active?.name}"?`, label: "Delete", run: () => removeProfile(app.settings) };
  }
</script>

<div class="profile">
  <span>Profile</span>
  {#if renaming}
    <input use:focus class="input name" aria-label="Profile name" maxlength="100" value={active?.name ?? ""} onblur={(e) => rename(e.currentTarget.value)}
      onkeydown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); else if (e.key === "Escape") { e.preventDefault(); renaming = false; } }} />
  {:else}
    <select class="input name" aria-label="Profile" value={s.profileId} onchange={(e) => pick(e.currentTarget.value)}>
      {#each s.profiles as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
    </select>
  {/if}
  <button class="btn" onclick={() => (renaming = true)}>Rename</button>
  <button class="btn" disabled={s.profiles.length >= MAX_PROFILES} onclick={() => addProfile(app.settings, "p" + Date.now().toString(36))} title="New profile, copied from this one"><Icon name="plus" size={14} />New</button>
  <button class="btn minimal" aria-label="Delete profile" disabled={s.profiles.length <= 1} onclick={remove}><Icon name="trash" size={14} /></button>
</div>

<style>
  .profile { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 14px; }
  .name { width: 150px; }
</style>
