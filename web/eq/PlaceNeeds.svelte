<script lang="ts">
  // What a picked place still lacks, with the steps. When it is all there, Dreepy moves to the place that was picked.
  import { placeInfo, type Place } from "../../shared/mode";
  import { untrack } from "svelte";
  import { watchExtension } from "../core/ext.svelte";
  import { pollGlobal } from "../core/global.svelte";
  import { helper } from "../core/helper.svelte";
  import { lacks, needState, pickPlace, wanted } from "../core/places.svelte";
  import Need from "./Need.svelte";

  let { place }: { place: Place } = $props();
  const missing = $derived(placeInfo(place).needs.filter((n) => needState(n) !== "ready"));
  $effect(() => watchExtension());
  $effect(() => { helper.connected; return pollGlobal(); });
  $effect(() => { if (wanted.place === place && lacks(place) === null) untrack(() => void pickPlace(place)); });
</script>

<div class="set-card needs" role="group" aria-label="{placeInfo(place).title} needs">
  {#each missing as n (n)}<Need need={n} row />{/each}
</div>

<style>
  .needs > :global(* + *) { border-top: 1px solid var(--line); }
</style>
