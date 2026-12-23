// The page's side of spatial playback in the web version: the service worker renders Atmos songs as /spatial/<id>.wav
// (web/pwa/spatial-sw.ts) but cannot open the user's files, so the page hands each song over before it plays,
// and answers when a restarted worker asks for one again.
import type { Solo, SpatialRender } from "../../../shared/openjoc";
import { isRender, spatialError } from "../../../shared/spatial/config";

/** The render (and what is isolated) is in the address (the worker reads only the path), so the browser never plays on from another render's buffered stream. */
export const spatialUrl = (id: number, render: SpatialRender, solo?: Solo | null, turn?: boolean) => `/spatial/${id}.wav?render=${encodeURIComponent(render)}${solo ? `&objects=${solo.objects}&speakers=${solo.speakers}` : ""}${turn ? "&turn=1" : ""}`;

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** The worker that controls this page. On the first visit it may still be starting, so it is waited for a few seconds. */
async function controller(): Promise<ServiceWorker> {
  const sc = navigator.serviceWorker;
  if (!sc) throw new Error("Atmos songs need the app's service worker, which this browser does not have: the service worker is not running.");
  if (!sc.controller) {
    await Promise.race([sc.ready, wait(5000)]).catch(() => {});
    if (!sc.controller) await Promise.race([new Promise((r) => sc.addEventListener("controllerchange", r, { once: true })), wait(3000)]);
  }
  if (!sc.controller) throw new Error("The service worker is not running yet");
  return sc.controller;
}

/** Gives the song (a cheap reference to the file) to the worker that controls this page. Throws with a message when there is none. */
export async function handOver(id: number, file: File, render: SpatialRender | null, solo: Solo | null = null, turn = false): Promise<void> {
  const sw = await controller();
  await new Promise<void>((resolve) => {
    const ch = new MessageChannel();
    const timer = setTimeout(resolve, 2000); // the worker's request handler asks again if it never heard
    ch.port1.onmessage = () => { clearTimeout(timer); resolve(); };
    sw.postMessage({ type: "spatial-song", id, file, render, solo, turn }, [ch.port2]);
  });
}

/** Answers the worker's "send me song N again" (after it was restarted). `get` returns null when the file is not at hand. */
export function answerWorker(get: (id: number) => Promise<{ file: File; render: SpatialRender | null; solo: Solo | null; turn?: boolean } | null>): void {
  navigator.serviceWorker?.addEventListener("message", (e) => {
    const m = e.data;
    if (!m || m.type !== "spatial-need" || !e.ports[0]) return;
    const port = e.ports[0];
    get(Number(m.id)).then((s) => port.postMessage(s ? { file: s.file, render: s.render, solo: s.solo, turn: s.turn } : null), () => port.postMessage(null));
  });
}

/** Which render the stream of `src` is in (the x-spatial-render header of a HEAD request); null if the worker does not say. Throws in the app's words. */
export async function renderOf(src: string, title: string): Promise<SpatialRender | null> {
  const res = await fetch(src, { method: "HEAD" }).catch(() => null);
  if (!res) throw new Error(spatialError(title, "service worker not running"));
  if (!res.ok) {
    // the worker's reason is in the body, which a HEAD request does not carry: ask for the first byte instead
    const why = res.status === 404 ? "did not hand over" : await fetch(src, { headers: { range: "bytes=0-0" } }).then((r) => r.text(), () => "").catch(() => "");
    throw new Error(spatialError(title, why));
  }
  const r = res.headers.get("x-spatial-render");
  return isRender(r) ? r : null;
}
