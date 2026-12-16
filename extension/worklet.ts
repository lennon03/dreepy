// The AudioWorklet: runs LiveEq on every render quantum, takes settings over the port and reports numbers ~20 times a second.
import { LiveEq } from "./dsp";
import type { ToWorklet } from "./messages";

class AdaptiveEqProcessor extends AudioWorkletProcessor {
  private eq: LiveEq | null = null;
  private since = 0;

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<ToWorklet>) => {
      const m = e.data;
      if (m.type !== "config") return;
      if (this.eq) this.eq.configure(m.config, m.table);
      else this.eq = new LiveEq(sampleRate, m.config, m.table);
    };
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    if (!this.eq || !out?.length) return true; // no settings yet: silence (the offscreen document sends them first)
    this.eq.process(inputs[0] ?? [], out);
    this.since += out[0].length;
    if (this.since >= sampleRate / 20) { this.since = 0; this.port.postMessage(this.eq.telemetry()); }
    return true;
  }
}

registerProcessor("adaptive-eq", AdaptiveEqProcessor);
