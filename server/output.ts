// Bit-perfect playback (Linux): runs dreepy-output (helper/bitperfect, which holds Hummingbird's output code) and passes the
// page's commands and song files to it. The protocol to the page is in shared/output.ts; helper/Output.cs is the Windows twin.
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { OutputCommand, OutputDevice, OutputInfo, OutputStatus } from "../shared/output";
import { OUTPUT_BIN } from "./output-bin";

/** A song file sent to be played, at most. */
export const SONG_MAX = 1024 * 1024 * 1024;

export interface Output {
  info(): Promise<OutputInfo>;
  command(c: OutputCommand): Promise<string | null>;
  /** Takes the request's body as the song and loads it. A sentence when it is not fine. */
  load(req: Request, query: URLSearchParams): Promise<string | null>;
  /** The page with this id has no socket left: what it was playing stops. */
  left(client: string): void;
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;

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

  const unsupported = () => (o.platform === "linux" ? null : "Bit-perfect playback is not available on this system.");
  const say = () => o.publish(JSON.stringify({ type: "output", status }));

  function spawn(path: string) {
    return Bun.spawn([path], { stdin: "pipe", stdout: "pipe", stderr: "inherit", env: o.env });
  }

  function heard(line: string) {
    let m: { type?: string; devices?: OutputDevice[]; message?: string };
    try { m = JSON.parse(line) as typeof m; } catch { return; }
    if (m.type === "status") { status = m as OutputStatus; say(); }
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
      return { supported: true, problem: null, devices, device, status };
    },

    async command(c) {
      if (c.cmd === "device") {
        if (c.value !== null && (typeof c.value !== "string" || c.value.length > 512)) return "device must be a name or null";
        device = c.value;
        writeFileSync(settings, JSON.stringify({ device }));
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
      tell(proc, { cmd: "load", load, path, start: Math.max(0, start), play: query.get("play") === "1", device });
      for (const f of old) rmSync(join(dir, f), { force: true }); // an open file stays readable
      return null;
    },

    left(client) {
      if (client === owner && child) tell(child, { cmd: "stop" });
    },
  };
}
