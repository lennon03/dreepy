// Tap for the shared engine's live correction: measures the K-weighted gated loudness of what it hears, reports it ~10 times a second.
// No outputs: the engine's audio never passes through here.
import { LiveMeter } from "../shared/liveCorrection";

class LiveMeterProcessor extends AudioWorkletProcessor {
  private meter = new LiveMeter(sampleRate);
  private since = 0;

  process(inputs: Float32Array[][]): boolean {
    const input = inputs[0];
    if (!input?.length) return true;
    this.meter.process(input);
    this.since += input[0].length;
    if (this.since >= sampleRate / 10) { this.since = 0; this.port.postMessage({ lufs: this.meter.lufs, held: this.meter.held }); }
    return true;
  }
}

registerProcessor("live-meter", LiveMeterProcessor);
