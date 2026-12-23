// Head turning: the virtual speakers plus OpenJOC's head turner, against the binaural render. Runs on the committed module and head.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { loadOpenJoc, type JocDecoder, type OpenJoc } from "./openjoc";
import { FRONT, MAX_PITCH, quaternion, type HeadPose } from "./spatial/head-pose";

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

  test("every pose the view reaches has a head, also at 44.1 kHz", async () => {
    const joc = await load();
    const head = joc.createHead({ hrtf: "dreepy", hrtfAsset, sampleRate: 44100 });
    for (let yaw = -180; yaw < 180; yaw += 30) for (let pitch = -MAX_PITCH; pitch <= MAX_PITCH; pitch += 30) expect(head.turn(quaternion({ yaw, pitch }))).toBe(true);
    head.free();
  });
});
