<script lang="ts">
  // The EQ profiles, in a ProfileBar.
  import { addProfile, removeProfile, switchProfile } from "../../shared/profiles";
  import { app, player } from "../core";
  import ProfileBar from "./ProfileBar.svelte";
</script>
<ProfileBar label="Profile" profiles={app.settings.profiles} activeId={app.settings.profileId}
  onpick={(id) => { player.boostOverride = null; switchProfile(app.settings, id); }}
  onadd={() => addProfile(app.settings, "p" + Date.now().toString(36))}
  onremove={() => removeProfile(app.settings)}
  onrename={(v) => { const p = app.settings.profiles.find((x) => x.id === app.settings.profileId); if (p) p.name = v; }} />
