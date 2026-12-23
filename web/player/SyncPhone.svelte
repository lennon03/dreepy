<script lang="ts">
  // Settings, Library: sync with the Android app over the local network (web/core/sync). Connect, look at what would
  // happen, answer the conflicts, copy.
  import { api, app } from "../core";
  import { parseAddress, phoneClient, SyncError } from "../core/sync/client";
  import { syncFolders } from "../core/sync/library";
  import { family, kindOf } from "../core/sync/paths";
  import { defaultChoice, resolve, type Conflict, type FileChoice, type ListChoice } from "../core/sync/plan";
  import { compare, execute, forget, type Progress, type Session, type Summary } from "../core/sync/run";
  import { canKeepFolders } from "../core/web/files";
  import { plural } from "./nav.svelte";
  import Seg from "./ui/Seg.svelte";

  const ADDRESS = "dreepy.sync.address";
  type Step = "connect" | "busy" | "preview" | "confirm" | "copy" | "done";
  let dialog = $state<HTMLDialogElement>();
  let step = $state<Step>("connect");
  let folders = $state.raw<Awaited<ReturnType<typeof syncFolders>>["folders"]>([]);
  let singles = $state(0), folderId = $state(0);
  let address = $state(localStorage.getItem(ADDRESS) ?? ""), code = $state("");
  let error = $state(""), status = $state("");
  let session = $state.raw<Session | null>(null);
  let choices = $state<Record<string, FileChoice | ListChoice>>({});
  let progress = $state.raw<Progress | null>(null);
  let summary = $state.raw<Summary | null>(null);
  let abort = new AbortController();

  async function open() {
    step = "connect"; error = ""; code = ""; session = null;
    dialog!.showModal();
    await read();
  }
  function close() { abort.abort(); dialog?.close(); }
  async function addFolder() {
    try { if (await api.pickFolder()) await read(); } catch (e) { error = (e as Error).message; }
  }
  async function read() {
    const got = await syncFolders();
    folders = got.folders; singles = got.singles;
    if (!folders.some((f) => f.id === folderId)) folderId = folders[0]?.id ?? 0;
  }

  async function connect(e: Event) {
    e.preventDefault();
    error = "";
    const folder = folders.find((f) => f.id === folderId);
    if (!folder) return;
    if (!parseAddress(address)) { error = "That is not an address of your network. It looks like 192.168.1.20."; return; }
    // the browser only asks inside the click, so before anything else
    const h = folder.handle as { requestPermission?(o: { mode: "readwrite" }): Promise<PermissionState> };
    let granted = true;
    try { granted = !h.requestPermission || (await h.requestPermission({ mode: "readwrite" })) === "granted"; } catch { granted = false; }
    if (!granted) { error = `Dreepy may not add files to "${folder.name}", so it cannot sync. Press Connect again and allow it.`; return; }
    localStorage.setItem(ADDRESS, address.trim());
    abort = new AbortController();
    step = "busy";
    try {
      session = await compare(address, code, folderId, abort.signal, (t) => (status = t));
      choices = Object.fromEntries(session.plan.conflicts.map((c) => [c.id, defaultChoice(c)]));
      step = "preview";
    } catch (e) {
      step = "connect";
      error = e instanceof SyncError && e.trouble === "cancelled" ? "" : (e as Error).message;
    }
  }

  const plan = $derived(session?.plan);
  const actions = $derived(plan ? resolve(plan, $state.snapshot(choices)) : null);
  const fileConflicts = $derived(plan?.conflicts.filter((c) => c.kind === "file") ?? []);
  const listConflicts = $derived(plan?.conflicts.filter((c) => c.kind === "list") ?? []);
  const replaced = $derived((actions?.transfers.filter((t) => t.replace) ?? []).map((t) => `${t.to} on ${t.from === "web" ? "the phone" : "this computer"}`)
    .concat((["web", "phone"] as const).flatMap((s) => (actions?.lists[s] ?? []).filter((o) => o.op === "set").map((o) => `Playlist "${o.name}" on ${s === "phone" ? "the phone" : "this computer"}`))));
  const nothing = $derived(!!actions && !actions.transfers.length && !actions.lists.web.length && !actions.lists.phone.length && !Object.keys(actions.left).length);

  const size = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : n < 1e9 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e9).toFixed(2)} GB`);
  const length = (s: number | undefined) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : "");
  const format = (p: string) => p.slice(p.lastIndexOf(".") + 1).toUpperCase();
  const date = (ms: number) => (ms ? new Date(ms).toLocaleDateString(undefined, { dateStyle: "medium" }) : "");
  const about = (to: "web" | "phone") => {
    const t = actions?.transfers.filter((x) => x.from !== to) ?? [];
    const songs = t.filter((x) => kindOf(x.to) === "song").length, rest = t.length - songs;
    const lists = actions?.lists[to].length ?? 0;
    return [songs ? plural(songs, "song") : "", rest ? plural(rest, "lyric or cover file") : "", lists ? plural(lists, "playlist change") : ""].filter(Boolean).join(", ") + (t.length ? ` (${size(t.reduce((a, x) => a + x.size, 0))})` : "") || "Nothing";
  };
  const only = (a: string[], b: string[]) => a.filter((x) => !b.includes(x)).length;
  const title = (fam: string) => session?.plan.web.files.concat(session.plan.phone.files).find((f) => family(f.path) === fam)?.path.replace(/^.*\/|\.[^.]+$/g, "") ?? fam;

  const fileOptions = $derived([{ id: "both", label: "Keep both" }, { id: "phone", label: "Use phone's" }, ...(plan?.phone.writable ? [{ id: "web", label: "Use website's" }] : []), { id: "skip", label: "Skip" }] as { id: FileChoice; label: string }[]);
  const listOptions: { id: ListChoice; label: string }[] = [{ id: "combine", label: "Combine" }, { id: "phone", label: "Use phone's" }, { id: "web", label: "Use website's" }, { id: "both", label: "Keep both" }];
  const all = (list: Conflict[], c: FileChoice | ListChoice) => { for (const x of list) choices[x.id] = c; };
  const shared = (list: Conflict[]) => (list.every((x) => choices[x.id] === choices[list[0]!.id]) ? choices[list[0]!.id]! : "");

  async function run() {
    if (!session || !actions) return;
    abort = new AbortController();
    // a new connection: the earlier one is tied to the comparing's cancel
    session.client = phoneClient(parseAddress(address)!, code.replace(/\s/g, ""), abort.signal);
    step = "copy"; progress = null;
    summary = await execute(session, $state.snapshot(actions) as typeof actions, abort.signal, (p) => (progress = p));
    await api.refreshTracks();
    step = "done";
  }
  const start = () => { if (replaced.length) step = "confirm"; else void run(); };
</script>

<section class="set-sec">
  <div class="set-sec-hd"><h3 class="sec-title">Sync with phone</h3></div>
  <div class="set-card">
    <div class="lab set-row">
      <div class="t">Dreepy on Android, over your Wi-Fi<small>{canKeepFolders ? "Songs, lyrics, covers, playlists and likes, both ways. Nothing is replaced unless you say so." : "This browser cannot do it. Use Chrome or Edge on a computer: Firefox and Safari do not let a page write to your folder or reach the phone."}</small></div>
      <button class="btn" disabled={!canKeepFolders || app.scan.running} onclick={open}>Sync with phone</button>
    </div>
  </div>
</section>

<!-- Escape is the dialog's, not the page's under it (focus may be on the body, so it is caught on the window) -->
<svelte:window onkeydowncapture={(e) => { if (e.key === "Escape" && dialog?.open) e.stopPropagation(); }} />
<!-- Escape would leave a copy running unseen -->
<dialog class="elev sync" bind:this={dialog} aria-label="Sync with phone" oncancel={(e) => { if (step === "copy") e.preventDefault(); else abort.abort(); }}>
  <h2 class="sec-title">Sync with phone</h2>

  {#if step === "connect"}
    {#if !folders.length}
      <p>A sync copies into a folder of your library, and there is none yet. An empty folder is fine.{singles ? " Songs added one by one have no folder, so they are not synced." : ""}</p>
      <div class="end"><button class="btn" onclick={close}>Close</button><button class="btn primary" onclick={addFolder}>Add Folders</button></div>
    {:else}
      <p>On the phone: Settings, Library, Sync with a computer. Type what it shows.</p>
      <form onsubmit={connect}>
        {#if folders.length > 1}<label>Folder on this computer<select class="input" bind:value={folderId}>{#each folders as f (f.id)}<option value={f.id}>{f.name}</option>{/each}</select></label>{/if}
        <label>Phone's address<input class="input" bind:value={address} placeholder="192.168.1.20" autocomplete="off" spellcheck="false" required /></label>
        <label>Code<input class="input code" bind:value={code} placeholder="123456" inputmode="numeric" autocomplete="off" maxlength="7" required /></label>
        <p class="hint">Your browser may ask to reach devices on your local network: allow it.{singles ? ` ${plural(singles, "song")} added one by one ${singles === 1 ? "is" : "are"} not synced: they belong to no folder.` : ""}</p>
        {#if error}<p class="problem" role="alert">{error}</p>{/if}
        <div class="end"><button type="button" class="btn" onclick={close}>Cancel</button><button class="btn primary" disabled={!folderId || !address.trim() || !code.trim()}>Connect</button></div>
      </form>
    {/if}

  {:else if step === "busy"}
    <p role="status">{status}</p>
    <div class="bar wait"><i></i></div>
    <div class="end"><button class="btn" onclick={() => abort.abort()}>Cancel</button></div>

  {:else if step === "preview" && plan}
    <div class="scroll">
      <dl class="counts">
        <dt>To the phone</dt><dd>{about("phone")}</dd>
        <dt>To this computer</dt><dd>{about("web")}</dd>
      </dl>
      {#if !plan.phone.writable}<p class="hint warn">The phone has not allowed changes to its folder, so songs only come from it. Allow it on the phone's Sync screen and connect again to send to it.</p>{/if}
      {#if session!.bad.length || plan.rejected.length}<p class="hint warn">{plural(session!.bad.length + plan.rejected.length, "file")} cannot be copied because the other device cannot hold the name: {[...session!.bad, ...plan.rejected].slice(0, 3).join(", ")}{session!.bad.length + plan.rejected.length > 3 ? "…" : ""}</p>{/if}
      {#if plan.left}<p class="hint">{plural(plan.left, "difference")} left as before. <button class="link" onclick={() => { forget(session!); session = { ...session! }; choices = Object.fromEntries(session.plan.conflicts.map((c) => [c.id, defaultChoice(c)])); }}>Ask again</button></p>{/if}

      {#if fileConflicts.length}
        <h3>{plural(fileConflicts.length, "file")} differ{fileConflicts.length === 1 ? "s" : ""}</h3>
        {#if fileConflicts.length > 1}<div class="choose all"><span>Apply to all</span><Seg label="All files" options={fileOptions} value={shared(fileConflicts) as FileChoice} onpick={(v) => all(fileConflicts, v)} /></div>{/if}
        {#each fileConflicts.slice(0, 200) as c (c.id)}
          {#if c.kind === "file"}
            <div class="clash">
              <div class="name">{c.web.path}</div>
              <table><tbody>
                {#each [["This computer", c.web], ["Phone", c.phone]] as const as [who, f]}
                  <tr><th>{who}</th><td>{size(f.size)}</td><td>{format(f.path)}</td><td>{length(f.sec)}</td><td>{date(f.mtime)}</td></tr>
                {/each}
              </tbody></table>
              <div class="choose"><Seg label={c.web.path} options={fileOptions} value={choices[c.id] as FileChoice} onpick={(v) => (choices[c.id] = v)} /></div>
            </div>
          {/if}
        {/each}
        {#if fileConflicts.length > 200}<p class="hint">{fileConflicts.length - 200} more are not listed. "Apply to all" covers them.</p>{/if}
      {/if}

      {#if listConflicts.length}
        <h3>{plural(listConflicts.length, "playlist")} differ{listConflicts.length === 1 ? "s" : ""}</h3>
        {#if listConflicts.length > 1}<div class="choose all"><span>Apply to all</span><Seg label="All playlists" options={listOptions} value={shared(listConflicts) as ListChoice} onpick={(v) => all(listConflicts, v)} /></div>{/if}
        {#each listConflicts as c (c.id)}
          {#if c.kind === "list"}
            {@const onlyWeb = only(c.web, c.phone)}
            {@const onlyPhone = only(c.phone, c.web)}
            <div class="clash">
              <div class="name">{c.name}</div>
              <p class="hint">This computer: {plural(c.web.length, "song")}{onlyWeb ? `, ${onlyWeb} of them only here (${c.web.filter((x) => !c.phone.includes(x)).slice(0, 2).map(title).join(", ")}${onlyWeb > 2 ? "…" : ""})` : ""}.<br />
                Phone: {plural(c.phone.length, "song")}{onlyPhone ? `, ${onlyPhone} of them only there (${c.phone.filter((x) => !c.web.includes(x)).slice(0, 2).map(title).join(", ")}${onlyPhone > 2 ? "…" : ""})` : ""}.{!onlyWeb && !onlyPhone ? " The order differs." : ""}</p>
              <div class="choose"><Seg label={c.name} options={listOptions} value={choices[c.id] as ListChoice} onpick={(v) => (choices[c.id] = v)} /></div>
            </div>
          {/if}
        {/each}
      {/if}
      {#if !nothing}<p class="hint">Deletions are not carried over: what you removed on one side only comes back from the other.</p>{/if}
    </div>
    {#if nothing}<p role="status">Both are up to date.</p>{/if}
    <div class="end"><button class="btn" onclick={close}>{nothing ? "Close" : "Cancel"}</button>{#if !nothing}<button class="btn primary" onclick={start}>Sync</button>{/if}</div>

  {:else if step === "confirm"}
    <p>These are replaced, and the old version is gone:</p>
    <ul class="scroll">{#each replaced.slice(0, 100) as r}<li>{r}</li>{/each}{#if replaced.length > 100}<li>and {replaced.length - 100} more</li>{/if}</ul>
    <div class="end"><button class="btn" onclick={() => (step = "preview")}>Back</button><button class="btn danger" onclick={run}>Replace and sync</button></div>

  {:else if step === "copy"}
    <p role="status">{progress?.file ? `${progress.done + 1} of ${progress.total}: ${progress.file}` : "Finishing…"}</p>
    <div class="bar"><i style:transform="scaleX({progress?.totalBytes ? Math.min(1, progress.bytes / progress.totalBytes) : progress?.file ? 0 : 1})"></i></div>
    <p class="hint">Keep the phone's Sync screen open.</p>
    <div class="end"><button class="btn" onclick={() => abort.abort()}>Cancel</button></div>

  {:else if step === "done" && summary}
    <p role="status" class:problem={!!summary.stopped}>{summary.stopped ? `Stopped: ${summary.stopped}` : summary.failed.length ? "Done, but not everything was copied." : "Done."}</p>
    <dl class="counts">
      <dt>Copied to the phone</dt><dd>{plural(summary.toPhone, "file")}</dd>
      <dt>Copied to this computer</dt><dd>{plural(summary.toWeb, "file")}</dd>
      {#if !summary.stopped}<dt>Playlist changes</dt><dd>{summary.lists}</dd>{/if}
    </dl>
    {#if summary.stopped}<p class="hint">Sync again to copy the rest: what is there already is skipped.</p>{/if}
    {#if summary.failed.length}<ul class="scroll">{#each summary.failed.slice(0, 100) as f}<li>{f.path}: {f.why}</li>{/each}</ul>{/if}
    <div class="end"><button class="btn primary" onclick={close}>Close</button></div>
  {/if}
</dialog>

<style>
  .sync { margin: auto; width: min(620px, calc(100vw - 24px)); max-width: none; max-height: calc(100vh - 48px); padding: 16px; border-radius: 12px; color: var(--text); font-size: 14px; line-height: 20px; }
  .sync[open] { display: flex; flex-direction: column; gap: 12px; }
  .sync::backdrop { background: #0000007a; }
  form, label { display: flex; flex-direction: column; gap: 4px; }
  form { gap: 12px; }
  .code { letter-spacing: .3em; }
  .hint { font-size: var(--fs-hint); line-height: var(--lh-hint); color: var(--text2); }
  .hint.warn { color: var(--warn); }
  .problem { color: var(--error); }
  .end { display: flex; justify-content: flex-end; gap: 6px; flex: none; }
  .scroll { min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; user-select: text; overflow-wrap: anywhere; }
  ul.scroll { display: block; margin: 0; padding-left: 18px; }
  .counts { display: grid; grid-template-columns: auto 1fr; gap: 4px 16px; margin: 0; }
  dt { color: var(--text2); }
  dd { margin: 0; }
  h3 { font-weight: 600; margin-top: 6px; }
  .clash { flex: none; display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--row-alt); }
  .name { font-weight: 500; overflow-wrap: anywhere; }
  table { border-collapse: collapse; font-size: var(--fs-hint); color: var(--text2); }
  th { font-weight: 500; text-align: left; padding-right: 12px; }
  td { padding-right: 12px; }
  .choose.all { display: flex; align-items: center; gap: 10px; }
  .choose.all > :global(.seg) { flex: 1; }
  .link { color: var(--link); }
  .bar { flex: none; height: 6px; border-radius: 3px; background: var(--range-track); overflow: hidden; }
  .bar i { display: block; height: 100%; background: var(--primary); transform-origin: left; }
  .bar.wait i { width: 30%; animation: slide 1.2s ease-in-out infinite alternate; }
  @keyframes slide { to { margin-left: 70%; } }
  @media (prefers-reduced-motion: reduce) { .bar.wait i { animation: none; } }
</style>
