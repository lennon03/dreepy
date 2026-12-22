import { describe, expect, test } from "bun:test";
import { analyze, integratedLoudness } from "../../../shared/loudness";
import { measureJob, type JobReply } from "./measure-job";
import { makeLanes } from "./measuring";

const tone = (n: number, a: number) => Float32Array.from({ length: n }, (_, i) => a * Math.sin(i / 7));

test("a song sent in pieces gives its loudness and, when asked, its profile; a mono one as both ears", () => {
  const x = tone(48000 * 3, 0.3), job = measureJob();
  for (const profile of [true, false]) {
    job({ type: "start", sampleRate: 48000, channels: 1, profile });
    for (let at = 0; at < x.length; at += 50000) expect(job({ type: "pcm", channels: [x.slice(at, at + 50000)] }).type).toBe("more");
    const done = job({ type: "end" }) as Extract<JobReply, { type: "done" }>;
    expect(done.lufs).toBeCloseTo(integratedLoudness([x, x], 48000)!, 9);
    expect(done.profile).toEqual(profile ? analyze([x, x], 48000) : undefined);
  }
});

describe("songs side by side", () => {
  const turn = () => new Promise((r) => setTimeout(r));
  function bench() {
    const started: number[] = [], done: (() => void)[] = [];
    let limit = 2, rested = 0;
    const lanes = makeLanes(() => limit, () => rested++);
    const add = (id: number) => void lanes.run(id, () => { started.push(id); return new Promise<void>((r) => done.push(r)); });
    return { lanes, add, started, done, set: (n: number) => { limit = n; }, rested: () => rested };
  }

  test("only as many as the limit says, and rest when nothing is left", async () => {
    const b = bench();
    [1, 2, 3, 4].forEach(b.add);
    expect(b.started).toEqual([1, 2]);
    b.set(1); // something plays now
    b.done[0]!(); await turn();
    expect(b.started).toEqual([1, 2]);
    b.done[1]!(); await turn();
    expect(b.started).toEqual([1, 2, 3]);
    b.done[2]!(); await turn(); b.done[3]!(); await turn();
    expect(b.rested()).toBe(1);
  });

  test("the song asked for goes first and does not wait", () => {
    const b = bench();
    b.set(1);
    [1, 2, 3].forEach(b.add);
    b.lanes.first(3);
    expect(b.started).toEqual([1, 3]);
  });
});
