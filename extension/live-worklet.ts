// Tap for the shared engine's live correction: K-weights what it hears and posts one block energy every 100 ms (LiveTracker, on
// the other side, does the rest). No outputs: the engine's audio never passes through here.
import { LiveMeter } from "../shared/liveCorrection";

class LiveMeterProcessor extends AudioWorkletProcessor {
  private meter = new LiveMeter(sampleRate, (energy) => this.port.postMessage({ energy }));

  process(inputs: Float32Array[][]): boolean {
    const input = inputs[0];
    if (input?.length) this.meter.process(input);
    return true;
  }
}

registerProcessor("live-meter", LiveMeterProcessor);
