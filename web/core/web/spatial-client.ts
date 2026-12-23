// The page's side of measuring Atmos songs. A song is cut into parts of 20 s that a few workers measure side by side
// (spatial-measure.ts), so it takes a fraction of the time, can say how far it is, and the song that plays goes before the others
// after at most one part. The workers are closed when there is nothing left to do.
import type { SpatialRender } from "../../../shared/openjoc";
import { spatialError } from "../../../shared/spatial/config";
import { auTable, type Units } from "../../../shared/spatial/units";
import type { Hop } from "../../../shared/loudness";
import { joinParts, partsOf, type Part, type PartReply, type PartRequest, type SpatialMeasure } from "./spatial-measure";

interface WorkerLike { postMessage(m: PartRequest): void; terminate(): void; onmessage: ((e: MessageEvent<PartReply>) => void) | null; onerror: ((e: ErrorEvent) => void) | null }
interface Job {
  id: number; render: SpatialRender; file: File; title: string;
  units: Units | null; parts: Part[]; todo: number[]; tried: Set<number>; done: number; hops: Hop[][];
  end(error: Error | null, r?: SpatialMeasure): void;
}
/** The measure was dropped because another render plays now. */
export class Dropped extends Error { override name = "Dropped"; }

export class SpatialMeasurer {
  private jobs: Job[] = []; // the first one goes first
  private promises = new Map<string, Promise<SpatialMeasure>>();
  private idle: WorkerLike[] = [];
  private busy = 0;
  /** Told how far a song is (0..1), and null when it is finished or given up. */
  onProgress: (id: number, part: number | null) => void = () => {};
  /** While music plays one worker measures: no spatial song waits for its measure. */
  constructor(private make: () => WorkerLike, private max: number, private playing: () => boolean = () => false) {}

  /** Measures a song in the given render. Asking again for a song that is on its way gives the same measure. */
  measure(id: number, file: File, render: SpatialRender, title: string): Promise<SpatialMeasure> {
    const key = `${id}:${render}`;
    let p = this.promises.get(key);
    if (!p) {
      p = new Promise<SpatialMeasure>((resolve, reject) => {
        const job: Job = {
          id, render, file, title, units: null, parts: [], todo: [], tried: new Set(), done: 0, hops: [],
          end: (error, r) => {
            const at = this.jobs.indexOf(job);
            if (at < 0) return; // ended before
            this.jobs.splice(at, 1);
            this.promises.delete(key);
            this.onProgress(id, null);
            if (error) reject(error); else resolve(r!);
            this.run();
          },
        };
        this.jobs.push(job);
        this.onProgress(id, 0);
        void auTable(async (o, n) => new Uint8Array(await file.slice(o, o + n).arrayBuffer())).then((u) => {
          job.units = u;
          job.parts = partsOf(u);
          job.todo = job.parts.map((_, i) => i);
          this.run();
        }).catch((e) => this.fail(job, e));
      });
      this.promises.set(key, p);
    }
    return p;
  }

  /** This song goes before the others from now on. */
  first(id: number): void {
    this.jobs.sort((a, b) => Number(b.id === id) - Number(a.id === id));
    this.run();
  }

  /** Gives up the songs that are measured in another render than the one that plays now. */
  keepOnly(render: SpatialRender): void {
    for (const j of [...this.jobs]) if (j.render !== render) j.end(new Dropped("another render plays now"));
  }

  private fail(job: Job, e: unknown) { job.end(new Error(spatialError(job.title, e instanceof Error ? e.message : String(e)))); }

  private run(): void {
    for (;;) {
      const job = this.jobs.find((j) => j.todo.length);
      if (!job || this.busy >= (this.playing() ? 1 : this.max)) break;
      this.start(job, job.todo.shift()!);
    }
    if (!this.busy) for (const w of this.idle.splice(0)) w.terminate();
  }

  /** A part that failed is tried once more, in a fresh worker and with only one of them: the browser may have been short of memory. */
  private retry(job: Job, i: number, why: string): void {
    if (!this.jobs.includes(job)) return;
    if (job.tried.has(i)) return this.fail(job, new Error(why));
    job.tried.add(i);
    job.todo.unshift(i);
    this.max = 1;
  }

  private start(job: Job, i: number): void {
    const w = this.idle.pop() ?? this.make();
    this.busy++;
    const back = (ok: boolean) => { this.busy--; w.onmessage = w.onerror = null; if (ok) this.idle.push(w); else w.terminate(); };
    w.onmessage = ({ data: r }) => {
      back(r.ok);
      if (!r.ok) this.retry(job, i, r.error);
      else if (this.jobs.includes(job)) {
        job.hops[i] = r.hops;
        job.done++;
        if (job.done < job.parts.length) this.onProgress(job.id, job.done / job.parts.length);
        else {
          let got: SpatialMeasure | null = null, error: Error | null = null;
          try { got = joinParts(job.hops, job.units!.sampleRate, job.render); } catch (e) { error = e as Error; }
          job.end(error, got ?? undefined);
        }
      }
      this.run();
    };
    w.onerror = (e) => { back(false); this.retry(job, i, e.message || "could not start the measuring decoder"); this.run(); };
    w.postMessage({ file: job.file, units: job.units!, render: job.render, part: job.parts[i]! });
  }
}

/** Half the processor, at most four: the song that plays is decoded at the same time. */
const workers = () => Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 2) / 2)));
export const spatialMeasurer = new SpatialMeasurer(() => new Worker("/spatial-worker.js", { type: "module" }) as unknown as WorkerLike, workers(),
  () => navigator.mediaSession?.playbackState === "playing");
