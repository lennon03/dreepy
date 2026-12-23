// The end of the chain while the app's USB output is on: an AudioWorklet that posts what would have gone to the speakers, as
// interleaved float stereo, and puts out silence itself. Kept as text: a worklet is loaded from an address of its own.

/** Frames a message: about 20 to 90 ms. */
export const CHUNK = 4096;

export const TAP = `registerProcessor("usb-tap", class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.fill = 0;
    this.chunk = new Float32Array(${CHUNK * 2});
    this.port.onmessage = () => (this.fill = 0); // a seek: what was gathered is old
  }
  process(inputs) {
    const [left, right = left] = inputs[0];
    if (!left) return true;
    for (let i = 0; i < left.length; i++) {
      this.chunk[this.fill++] = left[i];
      this.chunk[this.fill++] = right[i];
    }
    if (this.fill === ${CHUNK * 2}) {
      this.port.postMessage(this.chunk, [this.chunk.buffer]);
      this.chunk = new Float32Array(${CHUNK * 2});
      this.fill = 0;
    }
    return true; // the output is left as it comes: silence
  }
});`;
