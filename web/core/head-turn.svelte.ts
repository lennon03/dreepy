// Head turning without a tracker: the listener's head is turned by hand in the Spatial audio view (web only). While it is on, Atmos songs in
// a binaural render arrive as their virtual speakers and an audio worklet makes the ears (web/pwa/head-worklet.ts).
import type { SpatialRender } from "../../shared/openjoc";
import { hrtfFile } from "../../shared/openjoc-hrtf";
import { hrtfOf, isWide } from "../../shared/spatial/config";
import { cleanPose, FRONT, quaternion, type HeadPose } from "../../shared/spatial/head-pose";
import { hrtfCache } from "../../shared/spatial/hrtf-cache";
import type { HeadMessage, HeadReply } from "../pwa/head-worklet";
import type { Engine } from "./engine";
import { setTurner } from "./web/spatial-mode";

export const headUi = $state<{ on: boolean; pose: HeadPose; error: string }>({ on: false, pose: FRONT, error: "" });

const EVERY_MS = 40; // a turn takes the audio thread a few ms: not more often than this
let node: AudioWorkletNode | null = null;
let loaded = ""; // the render whose head the worklet has
let queue: Promise<unknown> = Promise.resolve();
let wait: ReturnType<typeof setTimeout> | null = null, late = false;
let peakDb = 0;

const send = (m: HeadMessage, move?: Transferable[]) => node?.port.postMessage(m, move ?? []);
function sendPose(): void {
  if (wait) { late = true; return; }
  send({ type: "turn", q: quaternion($state.snapshot(headUi.pose)) });
  wait = setTimeout(() => { wait = null; if (late) { late = false; sendPose(); } }, EVERY_MS);
}
export function turnTo(pose: HeadPose): void {
  headUi.pose = cleanPose(pose);
  sendPose();
}

/** The peak the chain keeps headroom for (app.peakDb): a turned head is held to it. */
export function headPeakDb(db: number): void {
  peakDb = db;
  send({ type: "peak", db });
}

async function load(engine: Engine, render: SpatialRender): Promise<void> {
  const ctx = engine.ctx!, id = hrtfOf(render)!;
  if (!node || node.context !== ctx) { // (a host's output rebuilds the context)
    loaded = "";
    await ctx.audioWorklet.addModule("/head-worklet.js");
    node = new AudioWorkletNode(ctx, "head-turn", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCountMode: "max", channelInterpretation: "discrete" });
    engine.insertHead(node);
    send({ type: "peak", db: peakDb });
    sendPose();
  }
  if (loaded === render) return;
  const [res, asset] = await Promise.all([fetch("/openjoc.wasm"), hrtfCache().get(hrtfFile(id))]);
  if (!res.ok || !asset) throw new Error("the decoder or the head model is not there");
  const wasm = await res.arrayBuffer(), to = node;
  loaded = "";
  const reply = new Promise<HeadReply>((resolve) => { to.port.onmessage = (e: MessageEvent<HeadReply>) => resolve(e.data); });
  send({ type: "head", wasm, hrtf: id, asset, wide: isWide(render) }, [wasm]);
  const r = await reply;
  if (r.error) throw new Error(r.error);
  loaded = render;
}

/** Lets the player's streams of a binaural render carry the virtual speakers while head turning is on. */
export function useHead(engine: Engine): void {
  setTurner((render) => {
    const next = queue.then(async () => {
      if (!headUi.on || !engine.ctx) return false;
      try { await load(engine, render); headUi.error = ""; return true; }
      catch (e) {
        console.warn("head turning:", e);
        headUi.error = "The head cannot be turned with this head model. Try another one.";
        return false;
      }
    });
    queue = next;
    return next;
  });
}
