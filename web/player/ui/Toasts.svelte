<script lang="ts">
  // Every toast of the app, stacked at the bottom right above the player bar: an error, the update, and
  // "X removed. Undo" (G1 option A, see toast.svelte.ts). One look for all; the error is red.
  import { api, app } from "../../core";
  import { report } from "../actions";
  import Icon from "./Icon.svelte";
  import { undoToast } from "./toast.svelte";
  import { enter } from "../../motion";

  const u = $derived(undoToast.cur);
  // the undo no longer fits (another profile, the list was replaced): the toast goes
  $effect(() => { if (u?.valid && !u.valid()) undoToast.close(); });
  let over = false, inside = false;
  const hold = () => undoToast.hold(over || inside);
</script>

<div class="toasts">
  {#if app.error}
    <div class="toast error" role="alert" use:enter={{ x: 24 }}><span>{app.error}</span><button class="nav-btn" onclick={() => (app.error = null)} aria-label="Dismiss"><Icon name="x" size={14} /></button></div>
  {/if}
  {#if app.update?.phase === "ready" && !app.updateToastClosed}
    <div class="toast" role="status" use:enter={{ x: 24 }}>
      <span>Dreepy {app.update.available?.label} is installed. It starts the next time you open the app.</span>
      <button class="btn" onclick={() => api.restartUpdate().catch(report)}>Restart now</button>
      <button class="nav-btn" onclick={() => (app.updateToastClosed = true)} aria-label="Dismiss"><Icon name="x" size={14} /></button>
    </div>
  {/if}
  <!-- always there, so a screen reader hears the text when it appears -->
  <div class="live" role="status">
    {#if u}
      <div class="toast" role="group" aria-label="Removed" use:enter={{ x: 24 }}
        onpointerenter={() => { over = true; hold(); }} onpointerleave={() => { over = false; hold(); }}
        onfocusin={() => { inside = true; hold(); }} onfocusout={(e) => { inside = e.currentTarget.contains(e.relatedTarget as Node); hold(); }}>
        <span>{u.text}</span>
        <button class="btn undo" onclick={() => undoToast.undo()}><Icon name="arrow-back-up" size={14} />Undo</button>
        <button class="nav-btn" onclick={() => undoToast.close()} aria-label="Dismiss"><Icon name="x" size={14} /></button>
      </div>
    {/if}
  </div>
</div>

<style>
  /* newest on top, the error at the bottom */
  .toasts { position: fixed; right: 12px; bottom: 78px; z-index: 75; display: flex; flex-direction: column-reverse; align-items: flex-end; gap: 8px; pointer-events: none; }
  .toast { pointer-events: auto; max-width: 420px; display: flex; align-items: center; gap: 8px; padding: 6px 6px 6px 12px; font-size: 14px; background: var(--bg2); border: 1px solid var(--border); border-radius: 6px; color: var(--text); user-select: none; box-shadow: var(--shadow-md); }
  .toast.error { background: #291817; border-color: #3f2423; color: #f2e8e8; user-select: text; }
  .toast span { min-width: 0; }
  .undo { gap: 6px; }
</style>
