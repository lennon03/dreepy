// The worker behind the Spatial audio view (built to /spatial-levels.js): decodes the song that plays a second time, in 7.1.4, some
// seconds ahead of the page's clock (shared/spatial/level-job.ts). It sleeps while the page holds it: the decode that plays comes first.
import { loadOpenJoc, type JocDecoder } from "../../../shared/openjoc";
import { frameCount, LevelJob } from "../../../shared/spatial/level-job";
import { PAST } from "../../../shared/spatial/kinds";
import { FRAME_BYTES, HOP } from "../../../shared/spatial/levels";
import { AU_SAMPLES, auTable } from "../../../shared/spatial/units";

/** One access unit: position records, levels and sounds where they are known (level-job.ts). */
export type ObjectData = { au: number; records: Float64Array; levels: Uint8Array | null; ear: Uint8Array | null };
export type LevelsRequest =
  | { type: "song"; job: number; file: File; /** Frames the page has already. */ have: Uint8Array | null }
  | { type: "clock"; /** Seconds. */ at: number; hold: boolean };
export type LevelsReply =
  | { type: "song"; job: number; samples: number; sampleRate: number; units: number }
  | { type: "data"; job: number; first: number; frames: Uint8Array; objects: ObjectData[] }
  | { type: "error"; job: number; message: string };

const LEAD = 20; // seconds ahead of the clock
const FIRST = 6, ENOUGH = 2; // seconds ahead that come before the past is begun, and that are kept while it is read
const BATCH = 8; // access units per message (a quarter of a second)
const scope = self as unknown as { onmessage: ((e: MessageEvent<LevelsRequest>) => void) | null; postMessage(m: LevelsReply, t?: Transferable[]): void };

let decoder: Promise<JocDecoder> | null = null;
const getDecoder = () => (decoder ??= (async () => {
  const res = await fetch("/openjoc.wasm");
  if (!res.ok) throw new Error("could not load the decoder");
  const d = (await loadOpenJoc(await res.arrayBuffer())).create({ renderer: "speaker", layout: "7.1.4" });
  d.enablePositions();
  return d;
})());

let running: Promise<void> = Promise.resolve();
let clock = 0, hold = true, job = 0;
let wake: (() => void) | null = null;
const sleep = () => new Promise<void>((r) => { wake = r; });
const tick = new MessageChannel(); // lets messages in between two steps, without a timer's delay
const breathe = () => new Promise<void>((r) => { tick.port1.onmessage = () => r(); tick.port2.postMessage(0); });

scope.onmessage = (e) => {
  const m = e.data;
  if (m.type === "clock") { clock = m.at; hold = m.hold; }
  else { job = m.job; running = running.then(() => run(m)).catch((x) => scope.postMessage({ type: "error", job: m.job, message: x instanceof Error ? x.message : String(x) })); }
  wake?.();
  wake = null;
};

async function run(m: Extract<LevelsRequest, { type: "song" }>): Promise<void> {
  if (m.job !== job) return;
  const read = async (o: number, n: number) => new Uint8Array(await m.file.slice(o, o + n).arrayBuffer());
  const [units, d] = await Promise.all([auTable(read), getDecoder()]);
  if (m.job !== job) return;
  const frames = new Uint8Array(64 * FRAME_BYTES);
  let first = -1, count = 0, objects: ObjectData[] = [];
  const flush = () => {
    if (!count && !objects.length) return;
    const bytes = frames.slice(0, count * FRAME_BYTES);
    scope.postMessage({ type: "data", job: m.job, first, frames: bytes, objects }, [bytes.buffer, ...objects.map((p) => p.records.buffer as ArrayBuffer)]);
    first = -1; count = 0; objects = [];
  };
  const total = frameCount(units.totalSamples);
  const have = m.have?.length === total ? m.have : new Uint8Array(total);
  const j = new LevelJob(units, read, d, have, {
    frame(i, bytes) {
      if (count && (i !== first + count || count === 64)) flush();
      if (!count) first = i;
      frames.set(bytes, count++ * FRAME_BYTES);
    },
    objects(au, records, levels, ear) { objects.push({ au, records, levels, ear }); },
  });
  scope.postMessage({ type: "song", job: m.job, samples: units.totalSamples, sampleRate: units.sampleRate, units: units.count });
  // the seconds before a seek are read too, once there is enough ahead: an object's kind is judged from both sides. In one go, as each change of place costs a restart
  let back = false;
  const more = async (at: number, to: (sec: number) => number) => {
    if (await j.step(at, to(back ? ENOUGH : FIRST))) { back = false; return true; }
    return (back = await j.step(Math.max(0, at - PAST * AU_SAMPLES), at)) || j.step(at, to(LEAD));
  };
  for (let n = 0; m.job === job;) {
    const at = clock * units.sampleRate;
    if (hold || !(await more(at, (sec) => at + sec * units.sampleRate))) { flush(); await sleep(); continue; }
    // soon after a start or a seek the picture waits for it: sent at once
    if (++n % BATCH === 0 || (first >= 0 && first * HOP < at + AU_SAMPLES * 16)) flush();
    await breathe();
  }
}
