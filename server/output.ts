// Bit-perfect playback and Direct to DAC (Linux): runs dreepy-output (helper/bitperfect, which holds Hummingbird's output code) and passes the
// page's commands and song files to it. The protocol to the page is in shared/output.ts; helper/Output.cs is the Windows twin.
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { liveVolume, nextGain, openGain, type GainState, type LiveGain } from "../shared/direct";
import type { WindowsVolume } from "../shared/types";
import { LIVE_MAX_BYTES, type LiveCommand, type OutputCommand, type OutputDevice, type OutputInfo, type OutputStatus } from "../shared/output";
import { OUTPUT_BIN } from "./output-bin";
import { deviceVolume, type ReadVolume } from "./output-volume";

/** A song file sent to be played, at most. */
export const SONG_MAX = 1024 * 1024 * 1024;

export interface Output {
  info(): Promise<OutputInfo>;
  command(c: OutputCommand): Promise<string | null>;
  /** Takes the request's body as the song and loads it. A sentence when it is not fine. */
  load(req: Request, query: URLSearchParams): Promise<string | null>;
  /** A message of this page's socket: a live command (text) or live sound (binary). Anything else is ignored. */
  live(client: string, message: string | Uint8Array): void;
  /** The page with this id has no socket left: what it was playing stops. */
  left(client: string): void;
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;
/** How often the device's volume is read while live sound has it, ms. */
const VOLUME_MS = 150;

/** The program: given by DREEPY_OUTPUT_BIN, built into the helper (copied out to the data folder), or the one built in the repo. */
async function binary(dir: string, env: NodeJS.ProcessEnv): Promise<string | null> {
  if (env.DREEPY_OUTPUT_BIN) return env.DREEPY_OUTPUT_BIN;
  if (OUTPUT_BIN) {
    const to = join(dir, "dreepy-output"), part = to + ".new";
    await Bun.write(part, Bun.file(OUTPUT_BIN));
    chmodSync(part, 0o755);
    renameSync(part, to); // never written in place: it may be running
    return to;
  }
  const dev = join(import.meta.dir, "..", "helper", "bitperfect", "target", "release", "dreepy-output");
  return existsSync(dev) ? dev : null;
}

export function createOutput(o: { dataDir: string; env: NodeJS.ProcessEnv; platform: string; publish: (message: string) => void }): Output {
  const dir = join(o.dataDir, "output"), settings = join(o.dataDir, "output.json");
  mkdirSync(dir, { recursive: true });
  const songs = () => readdirSync(dir).filter((f) => f.startsWith("song-"));
  for (const f of songs()) rmSync(join(dir, f), { force: true });

  let device: string | null = null;
  try { const d = (JSON.parse(readFileSync(settings, "utf8")) as { device?: unknown }).device; device = typeof d === "string" ? d : null; } catch { /* none chosen */ }

  let child: ReturnType<typeof spawn> | null = null;
  let status: OutputStatus | null = null;
  let problem: string | null = null;
  let owner: string | null = null; // the page that loaded the song
  let count = 0;
  let waiting: ((devices: OutputDevice[]) => void)[] = [];
  let livePage: string | null = null; // the page whose live sound is taken
  let chain: Promise<unknown> = Promise.resolve(); // live messages keep their order, also while the program starts
  // The system volume of the live sound: how to read it, the last reading, and what was decided for the opening `open`.
  let sound: { id: string; read: ReadVolume; last: WindowsVolume | null; open: number; gain: GainState | null } | null = null;
  // Exclusive ALSA goes past the system's volume, and whether the card's own mixer follows it cannot be told: applied here.
  // (A test can say the silent device has a volume control of its own.)
  const ownVolume = /(^|,)hw(,|$)/.test(o.env.DREEPY_OUTPUT_DUMMY ?? "");

  const unsupported = () => (o.platform === "linux" ? null : "Bit-perfect playback is not available on this system.");
  const say = () => o.publish(JSON.stringify({ type: "output", status }));

  function spawn(path: string) {
    return Bun.spawn([path], { stdin: "pipe", stdout: "pipe", stderr: "inherit", env: o.env });
  }

  const sendGain = (proc: ReturnType<typeof spawn>, open: number, g: LiveGain) => tell(proc, { cmd: "livegain", open, db: g.db, mute: g.mute });

  async function follow(mine: NonNullable<typeof sound>) {
    while (sound === mine) {
      await Bun.sleep(VOLUME_MS);
      const now = await mine.read();
      if (sound !== mine || !now) continue; // unreadable: the last gain holds
      mine.last = now;
      const was = mine.gain;
      if (!was || !child) continue;
      const next = (mine.gain = nextGain(was, now));
      if (next.gain.db !== was.gain.db || next.gain.mute !== was.gain.mute) sendGain(child, mine.open, next.gain);
      if (status?.live && JSON.stringify(liveVolume(next)) !== JSON.stringify(status.volume)) { status = { ...status, volume: liveVolume(next) }; say(); }
    }
  }

  /** A status of the program: the gain is decided for each opening it waits at, and the page is told who applies the volume. */
  function told(s: OutputStatus) {
    // (only statuses of this live sound count: one still on its way from before must not undo it)
    const mine = sound && s.load === sound.id ? sound : null;
    if (mine && s.state === "failed") sound = null;
    else if (mine && s.gainWanted && child) {
      const own = ownVolume || !!s.shared;
      mine.open = s.open!;
      mine.gain = openGain({ volume: own, mute: own }, mine.last);
      sendGain(child, mine.open, mine.gain.gain);
    }
    status = mine?.gain && s.live ? { ...s, volume: liveVolume(mine.gain) } : s;
    say();
  }

  function heard(line: string) {
    let m: { type?: string; devices?: OutputDevice[]; message?: string };
    try { m = JSON.parse(line) as typeof m; } catch { return; }
    if (m.type === "status") told(m as OutputStatus);
    else if (m.type === "devices") { for (const done of waiting.splice(0)) done(m.devices ?? []); }
    else if (m.type === "unsupported") problem = m.message ?? "The output program could not start.";
  }

  async function listen(proc: ReturnType<typeof spawn>) {
    const text = new TextDecoder();
    let rest = "";
    for await (const chunk of proc.stdout) {
      const lines = (rest + text.decode(chunk, { stream: true })).split("\n");
      rest = lines.pop()!;
      for (const line of lines) heard(line);
    }
    await proc.exited;
    if (child !== proc) return;
    child = null;
    sound = null;
    for (const done of waiting.splice(0)) done([]);
    if (status && status.state !== "idle") {
      status = { ...status, state: "failed", bitPerfect: null, reason: null, error: { code: "device-lost", message: "The output program stopped." } };
      say();
    }
  }

  async function running(): Promise<ReturnType<typeof spawn> | null> {
    if (child) return child;
    const path = await binary(dir, o.env);
    if (!path) { problem = "This helper was built without bit-perfect playback."; return null; }
    if (child) return child; // another request started it meanwhile
    try {
      problem = null;
      child = spawn(path);
      void listen(child);
    } catch (e) {
      problem = `The output program could not start: ${(e as Error).message}`;
    }
    return child;
  }

  const tell = (proc: ReturnType<typeof spawn>, command: Record<string, unknown>) => {
    proc.stdin.write(JSON.stringify(command) + "\n");
    void proc.stdin.flush();
  };

  return {
    async info() {
      const none = (why: string): OutputInfo => ({ supported: false, problem: why, devices: [], device, status: null });
      const why = unsupported();
      if (why) return none(why);
      const proc = await running();
      if (!proc) return none(problem!);
      const devices = await new Promise<OutputDevice[]>((done) => {
        waiting.push(done);
        setTimeout(() => done([]), 5000);
        tell(proc, { cmd: "devices" });
      });
      // a program that ends at once is missing a library it needs
      if (child !== proc) return none(problem ?? "The output program could not start. It needs the ALSA and PipeWire libraries.");
      return { supported: true, live: true, liveVolume: true, problem: null, devices, device, status };
    },

    async command(c) {
      if (c.cmd === "device") {
        if (c.value !== null && (typeof c.value !== "string" || c.value.length > 512)) return "device must be a name or null";
        device = c.value;
        writeFileSync(settings, JSON.stringify({ device }));
        livePage = null;
        sound = null;
        if (child) tell(child, { cmd: "stop" }); // the next song opens the new one
        return null;
      }
      if (c.cmd !== "play" && c.cmd !== "pause" && c.cmd !== "seek" && c.cmd !== "stop") return "unknown command";
      if (c.cmd === "seek" && !(typeof c.value === "number" && Number.isFinite(c.value))) return "seek needs a number of seconds";
      if (!child) return c.cmd === "stop" || c.cmd === "pause" ? null : "nothing is loaded";
      tell(child, c.cmd === "seek" ? { cmd: "seek", to: c.value } : { cmd: c.cmd });
      return null;
    },

    async load(req, query) {
      const load = query.get("load") ?? "", client = query.get("client") ?? "";
      const start = Number(query.get("start") ?? 0);
      if (!ID.test(load) || !ID.test(client) || !Number.isFinite(start)) return "bad request";
      const length = Number(req.headers.get("content-length") ?? 0);
      if (!(length > 0 && length <= SONG_MAX)) return "the song is too large";
      const proc = unsupported() ? null : await running();
      if (!proc) return unsupported() ?? problem;
      const old = songs();
      const path = join(dir, `song-${++count}`);
      await Bun.write(path, req);
      owner = client;
      livePage = null;
      sound = null;
      tell(proc, { cmd: "load", load, path, start: Math.max(0, start), play: query.get("play") === "1", device });
      for (const f of old) rmSync(join(dir, f), { force: true }); // an open file stays readable
      return null;
    },

    live(client, message) {
      if (!ID.test(client) || unsupported()) return;
      chain = chain.then(async () => {
        if (typeof message !== "string") {
          if (client === livePage && child && message.byteLength && message.byteLength <= LIVE_MAX_BYTES && message.byteLength % 8 === 0)
            tell(child, { cmd: "pcm", d: Buffer.from(message.buffer, message.byteOffset, message.byteLength).toString("base64") });
          return;
        }
        let m: Partial<Extract<LiveCommand, { cmd: "open" }>> & { cmd?: string; drain?: unknown };
        try { m = JSON.parse(message) as typeof m; } catch { return; }
        if (m?.type !== "live") return;
        if (m.cmd === "open") {
          if (typeof m.id !== "string" || !ID.test(m.id) || !Number.isInteger(m.rate) || m.rate! < 8000 || m.rate! > 384000) return;
          const proc = await running();
          if (!proc) return;
          owner = livePage = client;
          // the sink is found and read while the device is still free: the program takes it next
          const read = await deviceVolume(device), last = await read();
          sound = { id: m.id, read, last, open: 0, gain: null };
          void follow(sound);
          tell(proc, { cmd: "liveopen", load: m.id, rate: m.rate, device });
          return;
        }
        if (client !== livePage || !child) return;
        if (m.cmd === "play") tell(child, { cmd: "liveplay" });
        else if (m.cmd === "idle") tell(child, { cmd: "liveidle", drain: m.drain === true });
        else if (m.cmd === "flush") tell(child, { cmd: "liveflush" });
        else if (m.cmd === "close") { livePage = null; sound = null; tell(child, { cmd: "stop" }); }
      }).catch((e: Error) => console.error("live sound:", e.message));
    },

    left(client) {
      if (client === livePage) { livePage = null; sound = null; }
      if (client === owner && child) tell(child, { cmd: "stop" });
    },
  };
}
