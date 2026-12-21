// The page's side of spatial playback in the web version: the service worker renders Atmos songs as /spatial/<id>.wav
// (web/pwa/spatial-sw.ts) but cannot open the user's files, so the page hands each song over before it plays,
// and answers when a restarted worker asks for one again.
import type { SpatialRender } from "../../../shared/openjoc";

export const spatialUrl = (id: number) => `/spatial/${id}.wav`;

/** Gives the song (a cheap reference to the file) to the worker that controls this page. Throws with a message when there is none. */
export async function handOver(id: number, file: File, render: SpatialRender | null): Promise<void> {
  const sw = navigator.serviceWorker?.controller;
  if (!sw) throw new Error("Atmos songs play through the app's service worker, which is not running yet. Reload the page once and try again.");
  await new Promise<void>((resolve) => {
    const ch = new MessageChannel();
    const timer = setTimeout(resolve, 2000); // the worker's request handler asks again if it never heard
    ch.port1.onmessage = () => { clearTimeout(timer); resolve(); };
    sw.postMessage({ type: "spatial-song", id, file, render }, [ch.port2]);
  });
}

/** Answers the worker's "send me song N again" (after it was restarted). `get` returns null when the file is not at hand. */
export function answerWorker(get: (id: number) => Promise<{ file: File; render: SpatialRender | null } | null>): void {
  navigator.serviceWorker?.addEventListener("message", (e) => {
    const m = e.data;
    if (!m || m.type !== "spatial-need" || !e.ports[0]) return;
    const port = e.ports[0];
    get(Number(m.id)).then((s) => port.postMessage(s ? { file: s.file, render: s.render } : null), () => port.postMessage(null));
  });
}

/** Which render the stream of `src` is in (the x-spatial-render header of a HEAD request); null if the server does not say. */
export async function renderOf(src: string): Promise<SpatialRender | null> {
  const res = await fetch(src, { method: "HEAD" });
  if (!res.ok) throw new Error(res.status === 404 ? "The song is not available (Atmos playback)" : "Cannot play this Atmos song");
  const r = res.headers.get("x-spatial-render");
  return r === "stereo" || r === "binaural-ku100" || r === "binaural-kemar" ? r : null;
}
