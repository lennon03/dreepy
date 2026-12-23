// Direct to DAC, the audio thread's side (built to /direct-worklet.js): the finished sound goes out of this node in chunks, to the
// worker that sends it to the helper. Its own output is silence.
import { Tap } from "../../shared/direct-tap";

declare const AudioWorkletProcessor: { new (): { readonly port: MessagePort } };
declare function registerProcessor(name: string, processor: unknown): void;

registerProcessor("direct-tap", class extends AudioWorkletProcessor {
  private out: MessagePort | null = null;
  private tap = new Tap();
  private quiet = new Float32Array(128);
  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<{ port: MessagePort }>) => (this.out = e.data.port);
  }
  process(inputs: Float32Array[][]): boolean {
    const out = this.out, input = inputs[0]!;
    if (out) {
      const left = input[0] ?? this.quiet;
      this.tap.push(left, input[1] ?? left, (chunk) => out.postMessage(chunk, [chunk.buffer]));
    }
    return true;
  }
});
