// Direct to DAC, from the socket to the device: the real helper on a test port, with the real output program and its silent
// clocked device when that program is built (cargo build --release in helper/bitperfect), else with a stand-in that writes down
// what it is told. Linux only, as bit-perfect playback is.
import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OutputStatus } from "../shared/output";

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

  test.skipIf(!existsSync(BUILT))("a tone arrives at the fake device whole, without clicks, and stops when the page goes", async () => {
    const capture = join(dir, "capture.f32");
    const { base } = await helper({ DREEPY_OUTPUT_DUMMY: `clock,ppm=250,bits=32,capture=${capture}` });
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
