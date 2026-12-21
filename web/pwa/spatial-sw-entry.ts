// The service worker's side of spatial playback (E-AC-3 / Atmos songs), bundled to /sw-spatial.js and loaded by sw.js with
// importScripts. The page hands a song over before it plays it ({ type: "spatial-song", id, file, render }); if the worker was
// restarted and gets a request for a song it does not know, it asks the page that made the request ({ type: "spatial-need", id }).
// The wasm module is only read, and OpenJOC only made, at the first spatial request.
import { loadHrtf } from "../../shared/openjoc-hrtf";
import { spatialHandler, type SongOffer } from "./spatial-sw";

// the worker's global scope; only what is used here
const sw = self as unknown as {
  addEventListener(type: string, f: (e: any) => void): void;
  clients: { get(id: string): Promise<{ postMessage(m: unknown, t?: Transferable[]): void } | undefined> };
};

const handler = spatialHandler({
  async ask(clientId, id) {
    const client = clientId ? await sw.clients.get(clientId) : undefined;
    if (!client) return null;
    return new Promise<SongOffer | null>((resolve) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = (e) => resolve(e.data && e.data.file instanceof Blob ? { id, file: e.data.file, render: e.data.render ?? null } : null);
      client.postMessage({ type: "spatial-need", id }, [ch.port2]);
    });
  },
  async wasm() {
    const res = (await caches.match("/openjoc.wasm")) ?? (await fetch("/openjoc.wasm"));
    if (!res.ok) throw new Error("could not load the E-AC-3 decoder");
    return res.arrayBuffer();
  },
  // the page keeps the head model in Cache Storage (web/core/web/spatial.ts); here it is only read, never downloaded
  hrtf: (id) => loadHrtf(id, {
    cache: {
      async get(file) {
        const hit = await (await caches.open("openjoc-hrtf")).match(`/${file}`);
        return hit ? new Uint8Array(await hit.arrayBuffer()) : null;
      },
      async put() {},
    },
    fetch: () => Promise.reject(new Error("not downloaded in the service worker")),
  }),
});

sw.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || !url.pathname.startsWith("/spatial/")) return;
  e.respondWith(handler.handle(e.request, e.clientId).then((r) => r ?? fetch(e.request)));
});
sw.addEventListener("message", (e) => {
  const m = e.data;
  if (m && m.type === "spatial-song" && m.file instanceof Blob) {
    handler.add({ id: Number(m.id), file: m.file, render: m.render ?? null });
    e.ports[0]?.postMessage(true); // optional: the page can wait until the song is known
  }
});
