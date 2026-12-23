// Direct to DAC, from the socket to the device: the real helper on a test port, with the real output program and its silent
// clocked device when that program is built (cargo build --release in helper/bitperfect), else with a stand-in that writes down
// what it is told. Linux only, as bit-perfect playback is.
import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OutputStatus } from "../shared/output";
import { sinkOfCard } from "./output-volume";

const ROOT = join(import.meta.dir, "..");
const BUILT = join(ROOT, "helper", "bitperfect", "target", "release", "dreepy-output");
const ORIGIN = "http://dreepy.test";
const dir = mkdtempSync(join(tmpdir(), "dreepy-live-"));
const procs: { kill(): void }[] = [];
afterAll(() => { for (const p of procs) p.kill(); rmSync(dir, { recursive: true, force: true }); });

async function helper(env: Record<string, string>) {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const p = Bun.spawn(["bun", join(ROOT, "server", "main.ts")], {
    env: { ...process.env, SEV_HELPER_PORT: String(port), DREEPY_HELPER_DATA: join(dir, String(port)), DREEPY_HELPER_ORIGINS: ORIGIN, ...env },
    stdout: "ignore", stderr: "inherit",
  });
  procs.push(p);
  const base = `127.0.0.1:${port}`, headers = { origin: ORIGIN };
  for (let i = 0; i < 100; i++) {
    if (await fetch(`http://${base}/api/global`, { headers }).then((r) => r.ok, () => false)) break;
    await Bun.sleep(50);
  }
  return { base, headers };
}

function socket(base: string, client: string, origin = ORIGIN) {
  const ws = new WebSocket(`ws://${base}/ws/output?client=${client}`, { headers: { origin } } as unknown as string[]);
  const seen: OutputStatus[] = [];
  ws.onmessage = (e) => seen.push((JSON.parse(e.data as string) as { status: OutputStatus }).status);
  const opened = new Promise<boolean>((done) => { ws.onopen = () => done(true); ws.onerror = () => done(false); });
  return { ws, seen, opened };
}

/** A `pactl` whose one sink is at the dB in a file; with no file it cannot be read. Returns the PATH that finds it, and the setter. */
function pactl(name: string, db: number | null) {
  const bin = join(dir, name), file = join(bin, "db");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "pactl"), `#!/bin/sh
case "$1" in
info) echo "Default Sink: dac";;
get-sink-volume) [ -f "${file}" ] && echo "Volume: front-left: 32768 /  50% / $(cat "${file}") dB";;
get-sink-mute) echo "Mute: no";;
*) exit 1;;
esac
`);
  chmodSync(join(bin, "pactl"), 0o755);
  const set = (v: number | null) => (v === null ? rmSync(file, { force: true }) : writeFileSync(file, v.toFixed(2)));
  set(db);
  return { PATH: `${bin}:${process.env.PATH}`, set };
}

/** 10 ms of a 1 kHz tone at half scale. */
function chunk(n: number): Uint8Array<ArrayBuffer> {
  const a = new Float32Array(960);
  for (let i = 0; i < 480; i++) a[2 * i] = a[2 * i + 1] = 0.5 * Math.sin((2 * Math.PI * 1000 * (n * 480 + i)) / 48000);
  return new Uint8Array(a.buffer);
}

/** Sends the tone on a steady clock for `seconds`. */
async function send(ws: WebSocket, seconds: number) {
  const start = performance.now();
  for (let n = 0; n < seconds * 100; ) {
    while (n * 10 <= performance.now() - start && n < seconds * 100) ws.send(chunk(n++));
    await Bun.sleep(4);
  }
}

describe.skipIf(process.platform !== "linux")("Direct to DAC through the helper", () => {
  test("another website is refused, and the helper says it can take live sound", async () => {
    const { base, headers } = await helper({ DREEPY_OUTPUT_DUMMY: "clock" });
    expect(await socket(base, "a", "https://evil.example").opened).toBe(false);
    if (!existsSync(BUILT)) return;
    expect(((await (await fetch(`http://${base}/api/output`, { headers })).json()) as { live?: boolean }).live).toBe(true);
  });

  test("what the page sends reaches the program as commands, in order, from the page that opened only", async () => {
    const log = join(dir, "told.txt"), bin = join(dir, "stand-in");
    writeFileSync(bin, `#!/bin/sh\nexec cat >> "${log}"\n`);
    chmodSync(bin, 0o755);
    const { base } = await helper({ DREEPY_OUTPUT_BIN: bin });
    const a = socket(base, "a"), b = socket(base, "b");
    expect(await a.opened && await b.opened).toBe(true);
    a.ws.send(JSON.stringify({ type: "live", cmd: "open", id: "a-1", rate: 48000 }));
    a.ws.send(JSON.stringify({ type: "live", cmd: "play" }));
    a.ws.send(chunk(0));
    b.ws.send(chunk(1)); // not this page's sound
    b.ws.send(JSON.stringify({ type: "live", cmd: "close" }));
    a.ws.send(new Uint8Array(12)); // not whole frames
    a.ws.send("nonsense");
    a.ws.send(JSON.stringify({ type: "live", cmd: "open", id: "../x", rate: 48000 }));
    a.ws.send(JSON.stringify({ type: "live", cmd: "flush" }));
    a.ws.send(JSON.stringify({ type: "live", cmd: "idle", drain: true }));
    a.ws.close();
    await Bun.sleep(500);
    const told = readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { cmd: string; d?: string });
    expect(told.map((t) => t.cmd)).toEqual(["liveopen", "liveplay", "pcm", "liveflush", "liveidle", "stop"]);
    expect(Buffer.from(told[2]!.d!, "base64")).toEqual(Buffer.from(chunk(0)));
    b.ws.close();
  });

  // a stand-in program that writes down what it is told, and opens the device anew at every "liveopen" and "liveplay"
  async function volumes(env: Record<string, string>, device: string | null) {
    const log = join(dir, `gains-${Math.random()}.txt`), bin = join(dir, "opener");
    writeFileSync(bin, `#!${process.execPath}
import { appendFileSync } from "node:fs";
let open = 0, load = null;
for await (const line of console) {
  try { appendFileSync(process.env.TOLD, line + "\\n"); } catch {} // the folder goes when the tests end
  const m = JSON.parse(line);
  if (m.cmd === "liveopen") load = m.load;
  if (m.cmd === "liveopen" || m.cmd === "liveplay") console.log(JSON.stringify({ type: "status", load, state: "paused", live: true, endpoint: "x", open: ++open, gainWanted: true }));
}
`);
    chmodSync(bin, 0o755);
    const { base, headers } = await helper({ ...env, DREEPY_OUTPUT_BIN: bin, TOLD: log });
    if (device) await fetch(`http://${base}/api/output`, { method: "PUT", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ cmd: "device", value: device }) });
    const s = socket(base, "v");
    expect(await s.opened).toBe(true);
    const say = async (cmd: string) => { s.ws.send(JSON.stringify({ type: "live", cmd, id: "v-1", rate: 48000 })); await Bun.sleep(700); };
    const gains = () => readFileSync(log, "utf8").split("\n").filter((l) => l.includes("livegain")).map((l) => JSON.parse(l) as { open: number; db: number; mute: boolean });
    return { s, say, gains, seen: () => s.seen.at(-1)!.volume! };
  }

  test("the volume of the device's own sink is applied, followed, held when unreadable, and decided again at a new opening", async () => {
    const sink = pactl("vol", -18);
    const t = await volumes({ PATH: sink.PATH }, null);
    await t.say("open");
    expect(t.gains()).toEqual([{ cmd: "livegain", open: 1, db: -18, mute: false } as never]);
    expect([t.seen().by, t.seen().quiet, t.seen().system?.db]).toEqual(["dreepy", false, -18]);
    sink.set(-30);
    await Bun.sleep(700);
    expect(t.gains().at(-1)!.db).toBe(-30);
    expect(t.seen().system?.db).toBe(-30);
    sink.set(null);
    await Bun.sleep(700);
    expect(t.gains()).toHaveLength(2);
    await t.say("play"); // opened again: from the last reading of its sink
    expect(t.gains().at(-1)).toMatchObject({ open: 2, db: -30 });
    t.s.ws.close();
  });

  test("a device with a volume control of its own gets no gain", async () => {
    const t = await volumes({ PATH: pactl("own", -18).PATH, DREEPY_OUTPUT_DUMMY: "clock,hw" }, null);
    await t.say("open");
    expect(t.gains().at(-1)).toMatchObject({ db: 0, mute: false });
    expect(t.seen().by).toBe("dac");
    t.s.ws.close();
  });

  test("a chosen device is not given the default one's volume: without a sink of its own it plays quietly and says so", async () => {
    const t = await volumes({ PATH: pactl("other", 0).PATH }, "hw:CARD=nothere,DEV=0");
    await t.say("open");
    expect(t.gains().at(-1)).toMatchObject({ db: -40, mute: false });
    expect([t.seen().quiet, t.seen().system]).toEqual([true, null]);
    t.s.ws.close();
  });

  test("the sink of a card among pactl's sinks", () => {
    const listing = `Sink #52
\tName: alsa_output.pci.analog
\tProperties:
\t\talsa.card = "0"
\t\talsa.device = "0"
Sink #61
\tName: alsa_output.usb.dac
\tProperties:
\t\talsa.card = "2"
\t\talsa.device = "0"
`;
    expect(sinkOfCard(listing, "2", "0")).toBe("alsa_output.usb.dac");
    expect(sinkOfCard(listing, "0", "0")).toBe("alsa_output.pci.analog");
    expect(sinkOfCard(listing, "2", "1")).toBeNull();
    expect(sinkOfCard(listing, "1", "0")).toBeNull();
  });

  test.skipIf(!existsSync(BUILT))("a tone arrives at the fake device whole, without clicks, and stops when the page goes", async () => {
    const capture = join(dir, "capture.f32");
    const { base } = await helper({ PATH: pactl("full", 0).PATH, DREEPY_OUTPUT_DUMMY: `clock,ppm=250,bits=32,capture=${capture}` });
    const s = socket(base, "p");
    expect(await s.opened).toBe(true);
    s.ws.send(JSON.stringify({ type: "live", cmd: "open", id: "p-1", rate: 48000 }));
    s.ws.send(JSON.stringify({ type: "live", cmd: "play" }));
    await send(s.ws, 3);
    const last = s.seen.at(-1)!;
    expect([last.state, last.live, last.underruns, last.device, last.load]).toEqual(["playing", true, 0, "Fake DAC", "p-1"]);
    expect(last.delayMs!).toBeGreaterThan(60);
    expect(last.delayMs!).toBeLessThan(250);
    s.ws.close();
    await Bun.sleep(300);
    const size = Bun.file(capture).size;
    await Bun.sleep(300);
    expect(Bun.file(capture).size).toBe(size);
    const out = new Float32Array(readFileSync(capture).buffer);
    let peak = 0, step = 0, loud = 0;
    for (let i = 2; i < out.length; i += 2) {
      peak = Math.max(peak, Math.abs(out[i]!));
      step = Math.max(step, Math.abs(out[i]! - out[i - 2]!));
      if (Math.abs(out[i]!) > 0.49) loud++;
    }
    console.log(`end to end: ${out.length / 2} frames at the device, peak ${peak.toFixed(5)}, largest step ${step.toFixed(5)}, delay ${last.delayMs} ms`);
    expect(out.length / 2).toBeGreaterThan(48000 * 2.7);
    expect(peak).toBeGreaterThan(0.499);
    expect(peak).toBeLessThan(0.501);
    expect(loud).toBeGreaterThan(5000);
    expect(step).toBeLessThan(0.07); // the tone's own steepest: 0.0654
  }, 20000);
});
