<script lang="ts">
  // Updates: what is running, how new builds are found, and the buttons.
  import { api, app } from "../core";
  import { report } from "../player/actions";
  import Seg from "../player/ui/Seg.svelte";

  const u = $derived(app.update);
  const run = (p: Promise<unknown>) => void p.catch(report);
  const restart = () => run(api.restartUpdate());
  const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString(); };
  const running = $derived(u?.build ? `Version ${u.build.version}, commit ${u.build.commit.slice(0, 7)}` : "Not a built copy");
  const line = $derived.by(() => {
    if (!u) return "";
    if (u.phase === "checking") return "Checking...";
    if (u.phase === "downloading") return `Downloading ${u.available?.label ?? ""}: ${Math.round(u.progress * 100)}%`;
    if (u.phase === "ready") return `${u.available?.label} is installed. It starts the next time you open the app.`;
    if (u.error) return u.error;
    if (u.phase === "available") return `${u.available?.label} is available.`;
    return u.checkedAt ? `Up to date, checked ${ago(u.checkedAt)}.` : "Not checked yet.";
  });
</script>
{#if u}
  <div class="col">
    <div class="lab">
      <div class="t">{running}<small>{u.supported ? line : u.reason}</small></div>
      {#if u.supported}
        {#if u.phase === "ready"}<button class="btn primary" onclick={restart}>Restart now</button>
        {:else if u.phase === "available" && !u.auto}<button class="btn primary" onclick={() => run(api.installUpdate())}>Install</button>
        {:else}<button class="btn" disabled={u.phase === "checking" || u.phase === "downloading"} onclick={() => run(api.checkUpdate())}>Check now</button>{/if}
      {/if}
    </div>
    {#if u.supported}
      <div class="lab">
        <div class="t">Update automatically<small>Checks a few seconds after start and every 6 hours, and installs what it finds.</small></div>
        <button class="btn" class:primary={u.auto} role="switch" aria-checked={u.auto} aria-label="Update automatically" onclick={() => run(api.setUpdate({ auto: !u.auto }))}>{u.auto ? "On" : "Off"}</button>
      </div>
      <div class="lab">
        <div class="t">Which builds<small>Releases are tested versions. The latest commit is the newest build, often between releases.</small></div>
        <div class="seg"><Seg label="Which builds" value={u.channel} options={[{ id: "release", label: "Latest release" }, { id: "commit", label: "Latest commit" }]} onpick={(v) => run(api.setUpdate({ channel: v }))} /></div>
      </div>
    {/if}
  </div>
{/if}
<style>
  .col { display: flex; flex-direction: column; gap: 10px; }
  .seg { width: 260px; }
</style>
