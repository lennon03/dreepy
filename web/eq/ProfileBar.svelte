<script lang="ts">
  // Pick, name, copy and delete profiles of one kind (EQ or gear): the list, the active one and the actions come from the caller.
  import { MAX_PROFILES } from "../../shared/profiles";
  import { nav } from "../player/nav.svelte";
  import Icon from "../player/ui/Icon.svelte";

  let { label, bare = false, profiles, activeId, onpick, onadd, onremove, onrename, locked = false, full, canEmpty = false, addTip = "New one, copied from this one" }: {
    label: string; /** The section's title says it already. */ bare?: boolean; profiles: { id: string; name: string }[]; activeId: string;
    onpick: (id: string) => void; onadd: () => void; onremove: () => void; onrename: (name: string) => void;
    locked?: boolean; // the active one is built in: no rename, no delete
    full?: boolean; // no more New; by default when the list holds the most
    canEmpty?: boolean; // the last one can be deleted too
    addTip?: string;
  } = $props();

  const lockTip = "Built in: any change is saved in a new profile";
  const active = $derived(profiles.find((p) => p.id === activeId));
  let renaming = $state(false);
  const focus = (n: HTMLInputElement) => { n.focus(); n.select(); };
  function rename(v: string) {
    if (active && v.trim()) onrename(v.trim());
    renaming = false;
  }
  function remove() {
    nav.confirm = { title: `Delete ${label.toLowerCase()}`, message: `Delete the ${label.toLowerCase()} "${active?.name}"?`, label: "Delete", run: onremove };
  }
</script>

<div class="profile">
  {#if !bare}<span class="lb">{label}</span>{/if}
  {#if renaming}
    <input use:focus class="input name" aria-label={`${label} name`} maxlength="100" value={active?.name ?? ""} onblur={(e) => rename(e.currentTarget.value)}
      onkeydown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); else if (e.key === "Escape") { e.preventDefault(); renaming = false; } }} />
  {:else}
    <select class="input name" aria-label={label} value={activeId} onchange={(e) => onpick(e.currentTarget.value)}><button><selectedcontent></selectedcontent></button>
      {#each profiles as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
    </select>
  {/if}
  <button class="btn" disabled={locked} title={locked ? lockTip : ""} onclick={() => (renaming = true)}>Rename</button>
  <button class="btn" disabled={full ?? profiles.length >= MAX_PROFILES} onclick={onadd} title={addTip}><Icon name="plus" size={14} />New</button>
  <button class="btn minimal" aria-label={`Delete ${label.toLowerCase()}`} disabled={locked || (!canEmpty && profiles.length <= 1)} title={locked ? lockTip : ""} onclick={remove}><Icon name="trash" size={14} /></button>
</div>

<style>
  .profile { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 14px; }
  .lb { font-weight: 500; } /* a row title (G4) */
  .name { width: 270px; max-width: 100%; }
</style>
