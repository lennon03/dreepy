<script lang="ts">
  // Every toast of the app, stacked at the bottom right above the player bar: an error, the update and how to install the web version.
  // One look for all; the error is red.
  import { api, app } from "../../core";
  import { install } from "../../core/install.svelte";
  import { report } from "../actions";
  import Icon from "./Icon.svelte";
  import { enter } from "../../motion";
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
  {#if install.help}
    <div class="toast" role="status" use:enter={{ x: 24 }}><span>{install.help}</span><button class="nav-btn" onclick={() => (install.help = null)} aria-label="Dismiss"><Icon name="x" size={14} /></button></div>
  {/if}
</div>

<style>
  /* newest on top, the error at the bottom */
  .toasts { position: fixed; right: 12px; bottom: 78px; z-index: 75; display: flex; flex-direction: column-reverse; align-items: flex-end; gap: 8px; pointer-events: none; }
  .toast { pointer-events: auto; max-width: 420px; display: flex; align-items: center; gap: 8px; padding: 6px 6px 6px 12px; font-size: 14px; background: var(--bg2); border: 1px solid var(--border); border-radius: 6px; color: var(--text); user-select: none; box-shadow: var(--shadow-md); }
  .toast.error { background: #291817; border-color: #3f2423; color: #f2e8e8; user-select: text; }
  .toast span { min-width: 0; }
</style>
