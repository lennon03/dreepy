<script lang="ts">
  // Library settings in the app (core/host.ts libraryReport): what the last scan did, to read and copy.
  import { scanNative } from "../shims/folders";
  import { readReport, reportText } from "../report";

  let saved = $state.raw(readReport());
  let covers = $state.raw<{ made: number; none: number; ms: number } | null>(null);
  let open = $state(false);
  const text = $derived(saved ? reportText(saved, covers) : "");
  const stats = () => scanNative.stats().then((c) => { covers = c; }, () => {});
  $effect(() => {
    const again = () => { saved = readReport(); void stats(); };
    again();
    addEventListener("dreepy:scanned", again);
    return () => removeEventListener("dreepy:scanned", again);
  });
  let said = $state("Copy");
  async function copy() {
    try { await navigator.clipboard.writeText(text); said = "Copied"; setTimeout(() => (said = "Copy"), 2000); }
    catch { open = true; said = "Select the text"; }
  }
</script>
<section class="set-sec">
  <div class="set-sec-hd"><h3 class="sec-title">Scan report</h3><span class="end"><button class="btn press" disabled={!saved} onclick={copy}>{said}</button></span></div>
  <div class="set-card">
    {#if saved}
      <button class="set-row press show" aria-expanded={open} onclick={() => { open = !open; void stats(); }}>{open ? "Hide" : "Show"} the last scan</button>
      {#if open}<pre class="scan-report">{text}</pre>{/if}
    {:else}<div class="set-row none">No scan yet</div>{/if}
  </div>
</section>
<style>
  .show { width: 100%; text-align: left; }
  pre { margin: 0; padding: 8px 16px 12px; font-size: 12px; line-height: 17px; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; color: var(--text2); }
  .none { color: var(--text2); }
</style>
