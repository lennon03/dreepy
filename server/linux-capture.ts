// Listens to the system sound on Linux for global mode: the monitor of EasyEffects' sink (easyeffects_sink), which carries what
// the apps play BEFORE any effect, so Dreepy's own gain is never in what it hears. `parec` first, `pw-record` as the fallback,
// each a child process whose stdout is raw 48 kHz stereo float32. Nothing is played or written.

export const CAPTURE_RATE = 48000;
const BYTES_PER_FRAME = 8; // 2 channels x float32
const STALL_MS = 250; // no data for this long: the clock feeds silence (a monitor may deliver nothing while nothing plays)

/** The commands to try, in order. The pw-record flags are from its manual, not tried here: untested. */
export const CAPTURE_COMMANDS: string[][] = [
  ["parec", "-d", "easyeffects_sink.monitor", "--format=float32le", `--rate=${CAPTURE_RATE}`, "--channels=2", "--latency-msec=50"],
  ["pw-record", "--target", "easyeffects_sink", "-P", "stream.capture.sink=true", "--format", "f32", "--rate", String(CAPTURE_RATE), "--channels", "2", "--raw", "-"],
];

/** Turns the byte stream into left and right samples, whole frames only, and makes up silence from the clock when the stream stalls. Pure. */
export class Feeder {
  private rest = new Uint8Array(0);
  private total = 0; // frames given out since the clock was last aligned
  private origin: number; // ms at which `total` was 0
  private lastData: number;

  constructor(private sink: (left: Float32Array, right: Float32Array) => void, now: number) { this.origin = this.lastData = now; }

  data(bytes: Uint8Array, now: number): void {
    const all = new Uint8Array(this.rest.length + bytes.length);
    all.set(this.rest);
    all.set(bytes, this.rest.length);
    const frames = Math.floor(all.length / BYTES_PER_FRAME);
    this.rest = all.slice(frames * BYTES_PER_FRAME);
    if (frames === 0) return;
    const view = new DataView(all.buffer, all.byteOffset, frames * BYTES_PER_FRAME);
    const l = new Float32Array(frames), r = new Float32Array(frames);
    for (let i = 0; i < frames; i++) { l[i] = view.getFloat32(i * 8, true); r[i] = view.getFloat32(i * 8 + 4, true); }
    this.total += frames;
    this.lastData = now;
    this.origin = now - (this.total / CAPTURE_RATE) * 1000; // the clock follows the stream while it flows
    this.sink(l, r);
  }

  /** Call every 100 ms or so. While the stream is stalled, gives the silence that the clock says has passed. */
  tick(now: number): void {
    if (now - this.lastData < STALL_MS) return;
    const owed = Math.floor(((now - this.origin) / 1000) * CAPTURE_RATE) - this.total;
    if (owed < 480) return;
    const n = Math.min(owed, CAPTURE_RATE * 5);
    this.total += n;
    if (owed > n) this.origin = now - (this.total / CAPTURE_RATE) * 1000; // after a very long stall, do not catch up for ever
    this.sink(new Float32Array(n), new Float32Array(n));
  }
}

export interface CaptureHandle { stop(): void; readonly running: boolean; readonly error: string | null }
export type CaptureFactory = (sink: (left: Float32Array, right: Float32Array) => void) => CaptureHandle;

const RETRY_MS = 5000;

/** Runs the capture command with a slow restart when it fails or ends. */
export const startCapture: CaptureFactory = (sink) => {
  let stopped = false, running = false, error: string | null = null;
  let proc: ReturnType<typeof Bun.spawn> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let which = 0;
  const feeder = new Feeder(sink, Date.now());
  const clock = setInterval(() => { if (running) feeder.tick(Date.now()); }, 100);

  const retry = (why: string) => {
    running = false;
    error = why;
    proc = null;
    if (stopped) return;
    which = (which + 1) % CAPTURE_COMMANDS.length; // the other tool next time
    timer = setTimeout(launch, RETRY_MS);
  };
  const launch = () => {
    if (stopped) return;
    const cmd = CAPTURE_COMMANDS[which]!;
    let p: ReturnType<typeof Bun.spawn>;
    try { p = Bun.spawn(cmd, { stdin: "ignore", stdout: "pipe", stderr: "ignore" }); } catch { return retry(`${cmd[0]} is not installed`); }
    proc = p;
    running = true;
    error = null;
    void (async () => {
      try {
        const reader = (p.stdout as ReadableStream<Uint8Array>).getReader();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (!stopped && value) feeder.data(value, Date.now());
        }
      } catch { /* the process ended */ }
      if (!stopped && proc === p) retry(`${cmd[0]} stopped`);
    })();
  };
  launch();
  return {
    get running() { return running; },
    get error() { return error; },
    stop() {
      stopped = true;
      running = false;
      clearInterval(clock);
      if (timer) clearTimeout(timer);
      try { proc?.kill(); } catch { /* gone */ }
    },
  };
};
