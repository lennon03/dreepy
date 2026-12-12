<script lang="ts">
  import { nav } from "./nav.svelte";
  let value = $state("");
  let input = $state<HTMLInputElement>();
  const d = $derived(nav.dialog);
  $effect(() => { if (d) { value = d.value ?? ""; queueMicrotask(() => input?.focus()); } });
  const close = () => (nav.dialog = null);
  function ok() {
    if (!d) return;
    if (d.kind === "prompt" && !value.trim()) return;
    const f = d.onok;
    close();
    f(value);
  }
</script>
{#if d}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="overlay" onclick={close}>
    <form class="dlg" onclick={(e) => e.stopPropagation()} onsubmit={(e) => { e.preventDefault(); ok(); }} onkeydown={(e) => e.key === "Escape" && close()}>
      <h3>{d.title}</h3>
      {#if d.message}<p class="muted">{d.message}</p>{/if}
      {#if d.kind === "prompt"}<input class="input" bind:this={input} bind:value placeholder="Name" />{/if}
      <div class="btns"><button type="button" class="btn" onclick={close}>Cancel</button><button type="submit" class="btn {d.danger ? 'danger' : 'primary'}">{d.confirmLabel}</button></div>
    </form>
  </div>
{/if}
<style>
  .overlay { position: fixed; inset: 0; background: var(--overlay); display: grid; place-items: center; z-index: 200; }
  .dlg { background: var(--elevated); border: 1px solid var(--elevated-border); border-radius: 10px; padding: 20px; width: 360px; display: flex; flex-direction: column; gap: 12px; }
  p { margin: 0; }
  .btns { display: flex; justify-content: flex-end; gap: 8px; }
</style>
