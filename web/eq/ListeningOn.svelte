<script lang="ts">
  // "Listening on": the one picker of the profiles, on the Sound, Volume, Volume boost and Equalizer pages. A profile holds the
  // equalizer, the volume boost and the headphones with their curves, markers, limit and loud (shared/profiles.ts).
  import { BUILTIN_ID } from "../../shared/defaults";
  import { addProfile, canAdd, duplicateProfile, removeProfile, switchProfile } from "../../shared/profiles";
  import { app } from "../core";
  import { changeProfile } from "../core/store.svelte";
  import { nav } from "../player/nav.svelte";
  import Icon from "../player/ui/Icon.svelte";

  const s = $derived(app.settings);
  const active = $derived(s.profiles.find((p) => p.id === s.profileId));
  const builtIn = $derived(s.profileId === BUILTIN_ID);
  let naming = $state(false);
  const focus = (n: HTMLInputElement) => { n.focus(); n.select(); };

  async function make(how: typeof addProfile) {
    const before = s.profiles.length;
    await changeProfile((s) => how(s, "p" + Date.now().toString(36)));
    naming = app.settings.profiles.length > before;
  }
  function pick(e: Event) {
    const el = e.currentTarget as HTMLSelectElement, to = el.value;
    if (!to.startsWith("+")) return void changeProfile((s) => switchProfile(s, to));
    el.value = s.profileId;
    if (to === "+add") void make(addProfile);
    else if (to === "+copy") void make(duplicateProfile);
    else if (to === "+name") naming = true;
    else nav.confirm = { title: "Remove profile", message: `Remove the profile "${active?.name}"?`, label: "Remove", run: () => void changeProfile(removeProfile) };
  }
  function rename(v: string) {
    if (active && !builtIn && v.trim()) active.name = v.trim();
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
    <select class="input pick" aria-label="Listening on" value={s.profileId} onchange={pick}><button><selectedcontent></selectedcontent></button>
      {#each s.profiles as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
      <hr />
      <option value="+add" disabled={!canAdd(s)}>Add…</option>
      <option value="+copy" disabled={!canAdd(s)}>Duplicate</option>
      <option value="+name" disabled={builtIn}>Rename…</option>
      <option value="+remove" disabled={builtIn}>Remove…</option>
    </select>
  {/if}
</div>

<style>
  .on { display: flex; align-items: center; gap: 14px; min-height: 56px; padding: 10px 16px; }
  .on > :global(.icon) { color: var(--text2); }
  .t { flex: 1; min-width: 0; font-weight: 500; white-space: nowrap; }
  .pick { width: auto; max-width: min(260px, 55%); min-width: 0; min-height: 36px; font-weight: 500; }
  input.pick { width: 260px; }
  hr { border: 0; border-top: 1px solid var(--line); margin: 4px 0; }
</style>
