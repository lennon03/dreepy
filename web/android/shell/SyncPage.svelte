<script lang="ts">
  // The phone's end of a library sync: the server runs while this screen is open (SyncPlugin.java), and the computer's
  // page does the rest (web/core/sync).
  import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
  import { onMount } from "svelte";
  import { syncFolders } from "../../core/sync/library";
  import { phoneApp } from "../../core/sync/phone";
  import { rescanFolder } from "../../core/backend-web";
  import { api } from "../../core";
  import { plural } from "../../player/nav.svelte";
  import PageBar from "./PageBar.svelte";

  interface Native {
    start(o: { tree: string; id: string }): Promise<{ address: string; port: number; writable: boolean }>;
    stop(): Promise<void>;
    reply(o: { id: number; body?: string; error?: string }): Promise<void>;
    writable(o: { tree: string }): Promise<{ writable: boolean }>;
    allowWrite(o: { tree: string }): Promise<{ writable: boolean }>;
    addListener(event: "sync", f: (e: { type: "code"; code: string } | { type: "file"; path: string } | { type: "request"; id: number; name: string; body: string }) => void): Promise<PluginListenerHandle>;
  }
  const native = registerPlugin<Native>("Sync");
  const PORT = 47800;

  let folders = $state.raw<Awaited<ReturnType<typeof syncFolders>>["folders"]>([]);
  let singles = $state(0), folderId = $state(0), loaded = $state(false);
  let address = $state(""), code = $state(""), writable = $state(false), error = $state("");
  let received = $state(0), working = $state(""), done = $state(false);
  let answer: ReturnType<typeof phoneApp> | null = null;
  let unread = 0; // files that arrived since the library was last read
  let closed = false;

  const device = (() => {
    let d = localStorage.getItem("dreepy.sync.device");
    if (!d) localStorage.setItem("dreepy.sync.device", (d = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("")));
    return d;
  })();
  const folder = () => folders.find((f) => f.id === folderId);
  const where = () => { const h = folder()!.handle as unknown as { tree: string; id: string }; return { tree: h.tree, id: h.id }; };

  async function start() {
    error = ""; address = code = "";
    if (!folder() || closed) return;
    try {
      const s = await native.start(where());
      writable = s.writable;
      address = s.port === PORT ? s.address : `${s.address}:${s.port}`;
      answer = phoneApp(folderId, device, () => writable);
    } catch (e) { error = (e as Error).message; }
  }
  let choosing = false; // Android's folder screen is up: coming back from it, allow() starts again
  async function allow() {
    choosing = true;
    await native.stop();
    try { await native.allowWrite({ tree: where().tree }); } catch (e) { error = (e as Error).message; }
    choosing = false;
    await start();
  }
  async function request(id: number, name: string, body: string) {
    working = name === "apply" ? "Updating your library…" : "Comparing…";
    try {
      const out = await answer!(name, body);
      if (name === "apply") { unread = 0; done = true; }
      await native.reply({ id, body: out });
    } catch (e) { await native.reply({ id, error: (e as Error).message }); }
    working = "";
  }

  onMount(() => {
    const listening = native.addListener("sync", (e) => {
      if (e.type === "code") code = e.code;
      else if (e.type === "file") { received++; unread++; done = false; }
      else void request(e.id, e.name, e.body);
    });
    void (async () => {
      await listening;
      const got = await syncFolders();
      folders = got.folders; singles = got.singles; folderId = folders[0]?.id ?? 0;
      loaded = true;
      await start();
    })();
    // the server stops when the app goes out of sight: back again, it starts again, with a new code
    const seen = () => { if (document.visibilityState === "visible" && loaded && !closed && !choosing) void start(); };
    document.addEventListener("visibilitychange", seen);
    return () => {
      closed = true;
      document.removeEventListener("visibilitychange", seen);
      void listening.then((l) => l.remove());
      void native.stop();
      // a sync that broke off left files the library has not seen
      if (unread) void rescanFolder(folderId).then(() => api.refreshTracks());
    };
  });
</script>
<PageBar title="Sync with a computer" />
<div class="body">
  {#if !loaded}
    <p class="hint">Reading the library…</p>
  {:else if !folders.length}
    <p>Add a music folder first (an empty one is fine): a sync copies into it.{singles ? " Songs added one by one have no folder, so they are not synced." : ""}</p>
  {:else}
    {#if folders.length > 1}<label>Folder<select class="input" bind:value={folderId} onchange={() => void native.stop().then(start)}>{#each folders as f (f.id)}<option value={f.id}>{f.name}</option>{/each}</select></label>{/if}
    <p>On the computer, open Dreepy's website in Chrome or Edge: Settings, Library, Sync with phone.</p>
    {#if error}<p class="problem" role="alert">{error}</p><button class="btn press" onclick={start}>Try again</button>
    {:else if address}
      <dl>
        <dt>Address</dt><dd class="address">{address}</dd>
        <dt>Code</dt><dd class="code">{code.slice(0, 3)}&#8239;{code.slice(3)}</dd>
      </dl>
      <p role="status">{working || (done ? `Done. ${plural(received, "file")} received.` : received ? `${plural(received, "file")} received…` : "Waiting for the computer…")}</p>
      {#if !writable}
        <div class="set-card pad">
          <p>Dreepy may only read "{folder()?.name}", so the computer can copy from the phone but not to it.</p>
          <button class="btn primary press" onclick={allow}>Allow changes</button>
          <p class="hint">Android asks you to choose the same folder once more.</p>
        </div>
      {/if}
    {/if}
    <p class="hint">Keep this screen open: it stays on, and leaving it ends the connection. Both devices need the same Wi-Fi; guest networks often block this.{singles ? ` ${plural(singles, "song")} added one by one ${singles === 1 ? "is" : "are"} not synced: they belong to no folder.` : ""}</p>
  {/if}
</div>
<style>
  .body { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 16px; padding: 8px 20px 32px; font-size: 15px; line-height: 22px; }
  label { display: flex; align-items: center; gap: 12px; }
  dl { margin: 0; padding: 20px; border: 1px solid var(--line); border-radius: 12px; background: var(--row-alt); text-align: center; }
  dt { font-size: 13px; color: var(--text2); }
  dd { margin: 0 0 16px; font-weight: 600; user-select: text; }
  dd:last-child { margin: 0; }
  .address { font-size: 24px; line-height: 32px; overflow-wrap: anywhere; }
  .code { font-size: 44px; line-height: 56px; letter-spacing: .08em; }
  .set-card { display: flex; flex-direction: column; gap: 10px; align-items: flex-start; }
  .hint { font-size: 13px; line-height: 19px; color: var(--text2); }
  .problem { color: var(--error); }
</style>
