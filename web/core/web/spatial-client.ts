// The page's side of the measuring worker: one job at a time, a fresh module worker for each (it is gone when the job is done).
import type { SpatialRender } from "../../../shared/openjoc";
import type { MeasureReply } from "./spatial-measure";

let chain: Promise<unknown> = Promise.resolve();

/** Measures an Atmos song in a worker, in the given render. Jobs run one after the other. Throws with a plain message on failure. */
export function measureSpatial(file: File, render: SpatialRender, profile: boolean, title: string): Promise<Extract<MeasureReply, { ok: true }>> {
  const job = chain.then(() => new Promise<Extract<MeasureReply, { ok: true }>>((resolve, reject) => {
    const w = new Worker("/spatial-worker.js", { type: "module" });
    const done = (f: () => void) => { w.terminate(); f(); };
    w.onmessage = (e) => { const r = e.data as MeasureReply; done(() => (r.ok ? resolve(r) : reject(new Error(r.error)))); };
    w.onerror = (e) => done(() => reject(new Error(e.message || "Could not start the Atmos measuring worker")));
    w.postMessage({ type: "measure", file, render, profile, title });
  }));
  chain = job.catch(() => {});
  return job;
}
