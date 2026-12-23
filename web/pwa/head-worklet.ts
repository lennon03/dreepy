// The audio thread's side of head turning (built to /head-worklet.js): an Atmos song arrives as its 12 or 16 virtual speakers and leaves
// as two ears, made by OpenJOC for the way the head points and never past the song's peak (shared/spatial/head-guard.ts). A stereo stream passes unchanged, so the node can stay in the chain.
import { loadOpenJoc, type HeadTurner, type OpenJoc } from "../../shared/openjoc";
import type { HrtfId } from "../../shared/openjoc-hrtf";
import { PeakGuard } from "../../shared/spatial/head-guard";

export type HeadMessage =
  | { type: "head"; wasm: ArrayBuffer; hrtf: HrtfId; asset: Uint8Array; wide: boolean }
  | { type: "turn"; q: [number, number, number, number] }
  | { type: "peak"; db: number };
export type HeadReply = { type: "head"; error?: string };

// the worklet's global scope; only what is used here
declare const sampleRate: number;
declare const AudioWorkletProcessor: { new (): { readonly port: MessagePort } };
declare function registerProcessor(name: string, processor: unknown): void;

const QUANTUM = 128;

registerProcessor("head-turn", class extends AudioWorkletProcessor {
  private joc: OpenJoc | null = null;
  private head: HeadTurner | null = null;
  private q: [number, number, number, number] = [0, 0, 0, 1];
  private guard = new PeakGuard(QUANTUM, sampleRate);
  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<HeadMessage>) => {
      const m = e.data;
      if (m.type === "head") void this.load(m);
      else if (m.type === "peak") this.guard.setPeakDb(m.db);
      else { this.q = m.q; this.head?.turn(m.q); }
    };
  }
  private async load(m: Extract<HeadMessage, { type: "head" }>): Promise<void> {
    try {
      this.joc ??= await loadOpenJoc(m.wasm);
      this.head?.free();
      this.head = null;
      const head = this.joc.createHead({ hrtf: m.hrtf, hrtfAsset: m.asset, wide: m.wide, sampleRate });
      head.turn(this.q);
      this.head = head;
      this.port.postMessage({ type: "head" } satisfies HeadReply);
    } catch (e) {
      this.port.postMessage({ type: "head", error: e instanceof Error ? e.message : String(e) } satisfies HeadReply);
    }
  }
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const input = inputs[0]!, [left, right] = outputs[0]! as [Float32Array, Float32Array];
    if (!input.length) return true;
    const head = this.head;
    // speakers the head was not made for (the other layout is on its way): the front two, for that moment
    if (input.length <= 2 || !head || head.channelCount !== input.length) {
      left.set(input[0]!);
      right.set(input[1] ?? input[0]!);
      this.guard.reset();
      return true;
    }
    for (let c = 0; c < input.length; c++) head.input(c).set(input[c]!);
    head.render(QUANTUM);
    left.set(head.left.subarray(0, QUANTUM));
    right.set(head.right.subarray(0, QUANTUM));
    this.guard.run(left, right);
    return true;
  }
});
