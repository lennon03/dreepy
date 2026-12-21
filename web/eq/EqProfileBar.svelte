<script lang="ts">
  // The EQ profiles, in a ProfileBar.
  import { BUILTIN_ID } from "../../shared/defaults";
  import { addProfile, MAX_PROFILES, removeProfile, switchProfile } from "../../shared/profiles";
  import { app, player } from "../core";
  import ProfileBar from "./ProfileBar.svelte";
  let { bare = false }: { bare?: boolean } = $props();
  const user = $derived(app.settings.profiles.filter((p) => p.id !== BUILTIN_ID).length); // the built-in one does not count
</script>
<ProfileBar label="Profile" {bare} profiles={app.settings.profiles} activeId={app.settings.profileId}
  locked={app.settings.profileId === BUILTIN_ID} full={user >= MAX_PROFILES}
  onpick={(id) => { app.forked = null; player.boostOverride = null; switchProfile(app.settings, id); }}
  onadd={() => { app.forked = null; addProfile(app.settings, "p" + Date.now().toString(36)); }}
  onremove={() => { app.forked = null; removeProfile(app.settings); }}
  onrename={(v) => { const p = app.settings.profiles.find((x) => x.id === app.settings.profileId); if (p) p.name = v; }} />
