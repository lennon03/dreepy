// Head turning: the virtual speakers plus OpenJOC's head turner, against the binaural render. Runs on the committed module and head.
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { loadOpenJoc, type JocDecoder, type OpenJoc } from "./openjoc";
import { TruePeak } from "./loudness/truepeak";
import { PeakGuard } from "./spatial/head-guard";
import { FRONT, headFor, MAX_PITCH, quaternion, type HeadPose } from "./spatial/head-pose";

const SADIE = new URL("../vendor/openjoc/sadie-ii-d1-ku100.ojhrtf", import.meta.url); // not in git
const file = (path: string) => new Uint8Array(readFileSync(new URL(path, import.meta.url)));
const song = file("./fixtures/openjoc/joc.lifecycle.ec3"), hrtfAsset = file("../web/assets/hrtf/dreepy-default.sofa");
const load = () => loadOpenJoc(file("../vendor/openjoc/openjoc.wasm"));

function decode(d: JocDecoder): Float32Array[] {
  const parts = [d.decode(song), d.flush()];
  d.free();
  const out = parts[0]!.channelData.map(() => new Float32Array(parts[0]!.samplesDecoded + parts[1]!.samplesDecoded));
  let at = 0;
  for (const p of parts) { p.channelData.forEach((c, i) => out[i]!.set(c, at)); at += p.samplesDecoded; }
  return out;
}
function ears(joc: OpenJoc, speakers: Float32Array[], pose: HeadPose, sampleRate = 48000): Float32Array[] {
  const head = joc.createHead({ hrtf: "dreepy", hrtfAsset, wide: speakers.length === 16, sampleRate });
  expect(head.channelCount).toBe(speakers.length);
  expect(head.turn(quaternion(pose))).toBe(true);
  const n = speakers[0]!.length, out = [new Float32Array(n), new Float32Array(n)];
  for (let at = 0; at < n; at += 128) {
    const m = Math.min(128, n - at);
    speakers.forEach((s, c) => head.input(c).set(s.subarray(at, at + m)));
    head.render(m);
    out[0]!.set(head.left.subarray(0, m), at);
    out[1]!.set(head.right.subarray(0, m), at);
  }
  head.free();
  return out;
}
const worst = (a: Float32Array[], b: Float32Array[]) => a.reduce((w, c, i) => c.reduce((x, v, k) => Math.max(x, Math.abs(v - b[i]![k]!)), w), 0);
const power = (a: Float32Array) => a.reduce((s, v) => s + v * v, 0);

describe("head turning", () => {
  for (const wide of [false, true]) {
    test(`facing front is the binaural render (${wide ? "9.1.6" : "7.1.4"})`, async () => {
      const joc = await load();
      const fixed = decode(joc.create({ renderer: "binaural", hrtf: "dreepy", hrtfAsset, wide }));
      const speakers = decode(joc.create({ renderer: "virtual", wide }));
      expect(speakers.length).toBe(wide ? 16 : 12);
      const turned = ears(joc, speakers, FRONT);
      expect(worst(turned, fixed.map((c) => c.subarray(0, turned[0]!.length)))).toBeLessThan(1e-6);
    });
  }

  test("a sound in the middle moves to the other ear as the head turns", async () => {
    const joc = await load();
    const centre = Array.from({ length: 12 }, (_, c) => Float32Array.from({ length: 24000 }, (_, i) => (c === 2 ? Math.sin(i * 0.9) * 0.5 : 0)));
    const balance = (yaw: number) => { const [l, r] = ears(joc, centre, { yaw, pitch: 0 }); return power(l!) / power(r!); };
    expect(balance(60)).toBeGreaterThan(2); // turned right: the sound is on the left
    expect(balance(-60)).toBeLessThan(0.5);
  });

  test("a sound put on a side of the head is louder in that ear", async () => {
    const joc = await load();
    const centre = Array.from({ length: 12 }, (_, c) => Float32Array.from({ length: 24000 }, (_, i) => (c === 2 ? Math.sin(i * 0.9) * 0.5 : 0)));
    const balance = (az: number, el: number) => { const [l, r] = ears(joc, centre, headFor({ az, el })); return power(l!) / power(r!); };
    expect(balance(90, 0)).toBeLessThan(0.5); // on the right
    expect(balance(-90, 0)).toBeGreaterThan(2);
    expect(balance(45, 30)).toBeLessThan(0.7);
    expect(balance(-45, -30)).toBeGreaterThan(1.4);
  });

  test.skipIf(!existsSync(SADIE))("turned, it goes past the front's peak, and the guard holds it there", async () => {
    const joc = await load(), sadie = new Uint8Array(readFileSync(SADIE));
    const speakers = decode(joc.create({ renderer: "virtual" })).map((c) => c.subarray(0, 48000));
    const head = joc.createHead({ hrtf: "ku100", hrtfAsset: sadie, sampleRate: 48000 });
    const peakOf = (pose: HeadPose, guard: PeakGuard | null) => {
      head.turn(quaternion(pose));
      const peaks = [new TruePeak(), new TruePeak()], l = new Float32Array(128), r = new Float32Array(128);
      for (let at = 0; at < 48000; at += 128) {
        speakers.forEach((s, c) => head.input(c).set(s.subarray(at, at + 128)));
        head.render(128);
        l.set(head.left.subarray(0, 128));
        r.set(head.right.subarray(0, 128));
        guard?.run(l, r);
        [l, r].forEach((ear, i) => peaks[i]!.run(ear, 0, 128));
      }
      return 20 * Math.log10(Math.max(peaks[0]!.peak, peaks[1]!.peak));
    };
    const front = peakOf(FRONT, null), left = { yaw: -90, pitch: 0 };
    expect(peakOf(left, null)).toBeGreaterThan(front + 1);
    const guard = new PeakGuard(128, 48000);
    guard.setPeakDb(front);
    expect(peakOf(left, guard)).toBeLessThan(front + 0.1);
    head.free();
  }, 60000);

  test("every pose the view reaches has a head, also at 44.1 kHz", async () => {
    const joc = await load();
    const head = joc.createHead({ hrtf: "dreepy", hrtfAsset, sampleRate: 44100 });
    for (let yaw = -180; yaw < 180; yaw += 30) for (let pitch = -MAX_PITCH; pitch <= MAX_PITCH; pitch += 30) expect(head.turn(quaternion({ yaw, pitch }))).toBe(true);
    head.free();
  });
});
