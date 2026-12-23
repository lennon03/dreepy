<script lang="ts">
  // The guide inside the app: `/docs` and `/docs/<page>`. build-pwa.ts turns docs/guide/*.md into /docs-data/<page>.json
  // ({ title, html }) and /docs-data/pages.json; a page is fetched when it is opened.
  import { tick } from "svelte";
  import Icon from "../player/ui/Icon.svelte";
  import { DOCS_INDEX, docsPath } from "../router";
  import { follow } from "../router.svelte";
  import { host } from "../core/host";

  let { page }: { page: string } = $props();
  let pages = $state<{ slug: string; title: string }[]>([]);
  let doc = $state<{ title: string; html: string } | "missing" | null>(null);
  let box = $state<HTMLElement>();

  const listed = fetch("/docs-data/pages.json").then((r) => r.json() as Promise<typeof pages>).catch(() => []);
  void listed.then((p) => (pages = p));
  $effect(() => {
    const slug = page; // read here, so the effect follows the page
    let live = true;
    doc = null;
    // only a page of the list is fetched, so a wrong address makes no failing request
    void listed.then((p) => (slug === DOCS_INDEX || p.some((x) => x.slug === slug) ? fetch(`/docs-data/${slug}.json`).then((r) => (r.ok ? r.json() : "missing")) : "missing")).catch(() => "missing").then(async (d) => {
      if (!live) return;
      doc = d;
      document.title = d === "missing" ? "Dreepy guide" : `${d.title} - Dreepy`;
      await tick();
      const h = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
      if (h) h.scrollIntoView(); else box?.scrollTo(0, 0);
    });
    return () => { live = false; document.title = "Dreepy"; };
  });
</script>

<svelte:window onclick={follow} />
<div class="page" bind:this={box}>
  <div class="col">
    <nav class="top" aria-label="Dreepy">
      {#if !host.app}<a class="btn minimal" href="/"><Icon name="arrow-left" /> Home</a>{/if}
      <a class="btn minimal" href="/player"><Icon name="music" /> Player</a>
    </nav>
    <div class="body">
      <nav class="toc" aria-label="Guide pages">
        <a href="/docs" class:on={page === DOCS_INDEX} aria-current={page === DOCS_INDEX ? "page" : null}>Guide</a>
        {#each pages as p (p.slug)}<a href={docsPath(p.slug)} class:on={page === p.slug} aria-current={page === p.slug ? "page" : null}>{p.title}</a>{/each}
      </nav>
      <article class="doc">
        {#if doc === "missing"}
          <h1>Page not found</h1><p>There is no such page in the guide. <a href="/docs">Open the guide</a>.</p>
        {:else if doc}
          {@html doc.html}
        {/if}
      </article>
    </div>
  </div>
</div>

<style>
  .page { height: 100vh; height: 100dvh; overflow-y: auto; padding: 24px; user-select: text; }
  .col { max-width: 1040px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }
  .top { display: flex; gap: 8px; }
  a.btn { text-decoration: none; }
  .body { display: flex; align-items: flex-start; gap: 32px; }
  .toc { flex: none; position: sticky; top: 0; width: 200px; display: flex; flex-direction: column; gap: 2px; }
  .toc a { padding: 5px 10px; border-radius: 6px; font-size: 14px; line-height: 20px; color: var(--text2); text-decoration: none; }
  .toc a:hover { background: var(--nav-hover); color: var(--text); }
  .toc a.on { background: var(--nav-on); color: var(--text); font-weight: 500; }
  .doc { flex: 1; min-width: 0; max-width: 720px; padding-bottom: 48px; font-size: 15px; line-height: 24px; }
  @media (max-width: 760px) { .page { padding: 16px; } .body { flex-direction: column; gap: 16px; } .toc { position: static; width: 100%; flex-direction: row; flex-wrap: wrap; gap: 4px; } }
  .doc :global(h1) { font-size: 24px; font-weight: 600; line-height: 32px; margin: 0 0 12px; }
  .doc :global(h2) { font-size: 18px; font-weight: 600; line-height: 28px; margin: 28px 0 8px; }
  .doc :global(h3) { font-size: 16px; font-weight: 600; line-height: 24px; margin: 20px 0 6px; }
  .doc :global(p) { margin: 0 0 12px; color: var(--text); }
  .doc :global(ul), .doc :global(ol) { margin: 0 0 12px; padding-left: 22px; }
  .doc :global(li) { margin: 2px 0; }
  .doc :global(a) { color: #7fa6e0; }
  .doc :global(strong) { font-weight: 600; }
  .doc :global(code) { padding: 1px 5px; border-radius: 4px; background: var(--bg3); font-family: ui-monospace, "Cascadia Code", Consolas, monospace; font-size: 13px; }
  .doc :global(pre) { margin: 0 0 12px; padding: 12px; overflow-x: auto; border-radius: 8px; background: var(--bg3); }
  .doc :global(pre code) { padding: 0; background: none; }
  .doc :global(img) { display: block; max-width: 100%; height: auto; margin: 12px 0; border: 1px solid var(--line); border-radius: 8px; }
  .doc :global(blockquote) { margin: 0 0 12px; padding: 4px 14px; border-left: 3px solid var(--control-border); color: var(--text2); }
  .doc :global(blockquote.alert .alert-title) { font-weight: 600; color: var(--text); }
  .doc :global(hr) { border: 0; border-top: 1px solid var(--line); margin: 20px 0; }
  .doc :global(.table) { margin: 0 0 12px; overflow-x: auto; border: 1px solid var(--line); border-radius: 8px; }
  .doc :global(table) { width: 100%; border-collapse: collapse; font-size: 14px; line-height: 20px; }
  .doc :global(th), .doc :global(td) { padding: 8px 12px; text-align: left; vertical-align: top; border-bottom: 1px solid var(--line); }
  .doc :global(tr:last-child td) { border-bottom: 0; }
  .doc :global(th) { font-weight: 600; background: var(--bg2); }
</style>
