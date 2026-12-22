<script lang="ts">
  // The setup at /start: where Dreepy should work, what that needs (only that), what you listen on, how much boost. Everything is the
  // same setting as in the sound settings and applies at once, so it can be left at any step.
  import { PLACES, hasPlayer, placeInfo, type Place } from "../../shared/mode";
  import type { GearKind } from "../../shared/types";
  import { app, init } from "../core";
  import { watchExtension } from "../core/ext.svelte";
  import { globalMode, pollGlobal } from "../core/global.svelte";
  import { helper } from "../core/helper.svelte";
  import { currentPlace, usesSystemVolume } from "../core/mode.svelte";
  import { mobile } from "../core/mobile";
  import { PLACE_ICON, lacks, openPlayer, setPlace } from "../core/places.svelte";
  import { linux } from "../eq/globalText";
  import Need from "../eq/Need.svelte";
  import { enter } from "../motion";
  import Icon from "../player/ui/Icon.svelte";
  import Overlays from "../player/ui/Overlays.svelte";
  import Toasts from "../player/ui/Toasts.svelte";
  import BoostCurve from "../ui/BoostCurve.svelte";
  import Range from "../ui/Range.svelte";
  import { markSetUp } from "./done";
  import Hear from "./Hear.svelte";

  void init();
  $effect(() => watchExtension());
  $effect(() => { helper.connected; return pollGlobal(); });
  $effect(() => { if (!heard) return; document.title = "Set up Dreepy"; return () => { document.title = "Dreepy"; }; });

  const STEPS = ["Where", "Connect", "Listening", "Boost"];
  const FIRST = mobile ? 2 : 0; // a phone has only the player: nothing to choose or to connect
  let step = $state(FIRST), busy = $state(false), heard = $state(false);
  let place = $state<Place>(currentPlace());
  const missing = $derived(lacks(place));
  const s = $derived(app.settings);
  const kinds: { id: GearKind; label: string }[] = [{ id: "iem", label: "Earphones" }, { id: "headphones", label: "Headphones" }, { id: "speakers", label: "Speakers" }];
  const amounts = [{ v: 0.6, label: "Gentle" }, { v: 1, label: "Normal" }, { v: 1.4, label: "Strong" }];
  const amount = $derived(s.boostAmount ?? 1);
  let demo = $state(0.35);
  const needLine = (p: Place) => ({ player: "Nothing to install", browser: "Needs the browser extension", computer: `Needs the helper and ${linux ? "EasyEffects" : "Equalizer APO"}` })[p];

  async function next() {
    busy = true;
    try {
      // a place is only moved to once what it needs is there; the whole computer is switched on by the button that says so
      if (step === 0 && lacks(place) === null && place !== "computer") await setPlace(place);
      if (step === 1 && lacks(place) === null) await setPlace(place);
      if (step === 3) markSetUp();
      step++;
    } finally { busy = false; }
  }
  const nextLabel = $derived(step === 1 ? (missing ? "Continue without it" : place === "computer" && !globalMode.status?.enabled ? "Turn on Whole computer" : "Continue") : step === 3 ? "Finish" : "Continue");
  const heading = (n: HTMLElement) => n.focus();
  // "Open the player" after choosing another place switches back to the player's
  function music(e: MouseEvent) {
    if (hasPlayer(currentPlace()) || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    void openPlayer();
  }
</script>

{#if !heard}<Hear onnext={() => (heard = true)} />{:else}
<div class="page">
  <header><a class="brand" href="/"><img src="/icon.svg" alt="" width="24" height="24">Dreepy</a>
    {#if step < 4}<ol aria-label="Steps">{#each STEPS as t, i (t)}{#if i >= FIRST}<li class:on={i === step} class:past={i < step} aria-current={i === step ? "step" : null}>{t}</li>{/if}{/each}</ol>
    <a class="skip" href="/player">Skip setup</a>{/if}</header>

  <main>
    {#key step}<div class="step" use:enter={{ y: 6 }}>
      {#if step === 0}
        <h1 tabindex="-1" use:heading>Where do you want better sound?</h1>
        <p class="lead">You can change this at any time.</p>
        <div class="cards" role="radiogroup" aria-label="Where">
          {#each PLACES as p (p.id)}
            <button class="card" role="radio" aria-checked={place === p.id} class:on={place === p.id} onclick={() => (place = p.id)}>
              <Icon name={PLACE_ICON[p.id]} size={24} /><b>{p.title}</b><span>{p.line}</span><small>{needLine(p.id)}</small>
            </button>
          {/each}
        </div>
      {:else if step === 1}
        <h1 tabindex="-1" use:heading>{place === "player" ? "Follow your system volume?" : missing ? place === "browser" ? "Connect your browser" : "Connect your computer" : `${placeInfo(place).title} is ready`}</h1>
        <p class="lead">{place === "player" ? "Optional. The player also works without it." : missing ? "Parts show up here once they are installed." : ""}</p>
        <div class="needs">
          {#each placeInfo(place).needs as n (n)}<Need need={n} />{/each}
          {#if !placeInfo(place).needs.includes("helper")}<Need need="helper" optional />{/if}
        </div>
      {:else if step === 2}
        <h1 tabindex="-1" use:heading>What do you listen on?</h1>
        <div class="pick" role="radiogroup" aria-label="Listening on">
          {#each kinds as k (k.id)}<button role="radio" aria-checked={s.gear.kind === k.id} class:on={s.gear.kind === k.id} onclick={() => (s.gear.kind = k.id)}>{k.label}</button>{/each}
        </div>
        <div class="note">
          {#if usesSystemVolume()}<b>Dreepy follows your system volume</b>
            <p>Above {s.volumeWarnPercent}% the sound is cut. Change that limit in the settings.</p>
          {:else if place === "player"}<b>Set your system volume once</b>
            <p>Make it the loudest you would ever want. From then on use the player's slider, which the boost follows.</p>
          {:else}<b>Set your system volume once</b>
            <p>Make it the loudest you would ever want. From then on use the slider in the extension, which the boost follows.</p>{/if}
        </div>
      {:else if step === 3}
        <h1 tabindex="-1" use:heading>How much bass and treble at low volume?</h1>
        <p class="lead">Move the volume to see it.</p>
        <div class="pick" role="radiogroup" aria-label="Boost">
          {#each amounts as a (a.v)}<button role="radio" aria-checked={Math.abs(amount - a.v) < 0.01} class:on={Math.abs(amount - a.v) < 0.01} onclick={() => { s.boostAmount = a.v; s.volumeEqEnabled = true; }}>{a.label}</button>{/each}
        </div>
        <div class="demo"><BoostCurve volume={demo} {amount} height={170} />
          <div class="vol"><Icon name="volume" size={18} /><Range label="Volume to preview" value={demo} min={0.03} text="{Math.round(demo * 100)}%" oninput={(v) => (demo = v)} /><output>{Math.round(demo * 100)}%</output></div></div>
      {:else}
        <h1 tabindex="-1" use:heading>Dreepy is set up</h1>
        {#if missing}<p class="lead">{placeInfo(place).title} is not on yet. Pick it on the Sound page once it is installed.</p>
        {:else if place === "browser"}<p class="lead">Click the Dreepy icon in each tab that plays sound.</p>
        {:else if place === "computer" && globalMode.status?.active}<p class="lead">Everything this computer plays now goes through Dreepy.</p>
        {:else if place === "computer"}<p class="lead">Whole computer is not on yet. Pick it on the Sound page.</p>
        {:else}<p class="lead">Add your music folder and press play.</p>{/if}
        <div class="act">
          {#if place === "player"}<a class="btn primary xl" href="/player">Open the player</a><a class="btn xl" href="/settings">Sound settings</a>
          {:else}<a class="btn primary xl" href="/settings">Sound settings</a><a class="btn xl" href="/player" onclick={music}>Open the player</a>{/if}
        </div>
      {/if}
      {#if step < 4}<div class="act">
        <button class="btn xl" class:primary={!(step === 1 && missing)} disabled={busy || !app.ready} onclick={next}>{nextLabel}</button>
        {#if step > FIRST}<button class="btn minimal xl" onclick={() => step--}>Back</button>{/if}
      </div>{/if}
    </div>{/key}
  </main>
</div>
{/if}
<Toasts />
<Overlays />

<style>
  .page { height: 100vh; height: 100dvh; overflow-y: auto; background: var(--bg1); user-select: text; }
  header { display: flex; align-items: center; justify-content: space-between; gap: 24px; max-width: 960px; margin: 0 auto; padding: 24px 32px 0; font-size: 14px; }
  .brand { display: flex; align-items: center; gap: 10px; font-size: 16px; font-weight: 600; color: var(--text); text-decoration: none; }
  header ol { display: flex; gap: 24px; margin: 0; padding: 0; list-style: none; color: var(--text-off); }
  header li { padding-bottom: 4px; border-bottom: 2px solid transparent; }
  header li.on { color: var(--text); border-color: var(--toggled); }
  header li.past { color: var(--text2); }
  .skip { color: var(--text2); text-decoration: none; }
  .skip:hover { color: var(--text); }
  main { max-width: 784px; margin: 0 auto; padding: clamp(32px, 9vh, 88px) 32px 48px; }
  h1 { font-size: clamp(26px, 4vw, 34px); font-weight: 600; line-height: 1.2; letter-spacing: -.02em; text-wrap: balance; outline: none; }
  .lead { margin: 10px 0 28px; font-size: 16px; line-height: 25px; color: var(--text2); max-width: 40em; }
  .cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
  .card { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding: 20px; border: 1px solid var(--control-border); border-radius: 12px; font-size: 14px; line-height: 21px; color: var(--text2); }
  .card b { margin-top: 10px; font-size: 16px; font-weight: 600; line-height: 24px; color: var(--text); }
  .card small { margin-top: auto; padding-top: 12px; font-size: 13px; line-height: 20px; }
  .card:hover { border-color: var(--control-border-hover); background: var(--row-alt); }
  .card.on { border-color: var(--toggled); background: #3766ad26; box-shadow: inset 0 0 0 1px var(--toggled); }
  .card.on > :global(.icon) { color: var(--link); }
  .needs { border: 1px solid var(--line); border-radius: 12px; }
  .needs > :global(* + *) { border-top: 1px solid var(--line); }
  h1 + .pick { margin-top: 28px; }
  .pick { display: flex; gap: 12px; }
  .pick button { flex: 1; padding: 16px; border: 1px solid var(--control-border); border-radius: 12px; font-size: 15px; font-weight: 500; line-height: 20px; text-align: center; }
  .pick button:hover { border-color: var(--control-border-hover); background: var(--row-alt); }
  .pick button.on { border-color: var(--toggled); background: #3766ad26; box-shadow: inset 0 0 0 1px var(--toggled); }
  .note { margin-top: 28px; font-size: 15px; line-height: 24px; }
  .note b { font-weight: 600; }
  .note p { color: var(--text2); max-width: 42em; }
  .demo { margin-top: 16px; border-radius: 12px; background: var(--frame); overflow: hidden; }
  .vol { display: flex; align-items: center; gap: 14px; padding: 12px 20px 18px; }
  output { width: 3em; text-align: right; font-size: 14px; font-weight: 600; }
  .act { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 32px; }
  a.btn { text-decoration: none; }
  .btn.xl { padding: 11px 18px; font-size: 15px; font-weight: 500; line-height: 20px; border-radius: 8px; box-shadow: none; }
  @media (max-width: 640px) { header, main { padding-inline: 20px; } header ol { gap: 12px; font-size: 12px; } .brand { font-size: 0; gap: 0; } .cards { grid-template-columns: 1fr; } .pick { flex-direction: column; } }
</style>
