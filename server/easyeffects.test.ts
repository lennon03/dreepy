import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { flatLines, foundInstances, parseReply, pickInstance, planCommands, probeLine, unixTransport, wantedProps, NEED_SECOND, type Transport } from "./easyeffects";
import { Feeder } from "./linux-capture";
import { GlobalController } from "./global-linux";
import type { GlobalTable } from "../shared/global";

test("replies", () => {
  expect(parseReply("error_plugin_not_found\n")).toEqual({ kind: "error", code: "error_plugin_not_found" });
  expect(parseReply("-3.5\n")).toEqual({ kind: "number", value: -3.5 });
  expect(parseReply("IIR")).toEqual({ kind: "text", value: "IIR" });
  expect(foundInstances(["32", "error_plugin_not_found", "32"])).toEqual([0, 2]);
});

test("only a second Equalizer is Dreepy's", () => {
  expect(pickInstance([])).toEqual({ problem: NEED_SECOND });
  expect(pickInstance([0])).toEqual({ problem: NEED_SECOND });
  expect(pickInstance([0, 2, 1])).toEqual({ id: 2 });
});

test("commands: all once, then only what changed", () => {
  const want = { gainDb: -2.5, filters: [{ type: "pk" as const, freq: 100, q: 1, gainDb: 3 }, { type: "lsq" as const, freq: 50, q: 0.7, gainDb: 1 }, { type: "hsq" as const, freq: 9000, q: 0.7, gainDb: -1 }] };
  const a = planCommands(1, want, new Map());
  expect(a.lines).toContain("set_property:output:equalizer:1:outputGain:-2.5\n");
  expect(a.lines).toContain("set_property:output:equalizer:1:left:band0Type:1\n"); // bell
  expect(a.lines).toContain("set_property:output:equalizer:1:left:band1Type:5\n"); // low shelf
  expect(a.lines).toContain("set_property:output:equalizer:1:left:band2Type:3\n"); // high shelf
  expect(a.lines).toContain("set_property:output:equalizer:1:left:band2Mode:6\n"); // APO (DR)
  expect(a.lines).toContain("set_property:output:equalizer:1:left:band3Type:0\n"); // unused bands off
  expect(planCommands(1, want, a.sent).lines).toEqual([]);
  const b = planCommands(1, { ...want, gainDb: -3, filters: [{ ...want.filters[0]!, gainDb: 4 }, ...want.filters.slice(1)] }, a.sent);
  expect(b.lines).toEqual(["set_property:output:equalizer:1:outputGain:-3\n", "set_property:output:equalizer:1:left:band0Gain:4\n"]);
  expect(wantedProps({ gainDb: 99, filters: [] }).get("outputGain")).toBe("36"); // within -36..36
  expect(flatLines(1)).toContain("set_property:output:equalizer:1:outputGain:0\n");
});

test("the feeder keeps whole frames and makes up silence when the stream stalls", () => {
  const got: number[] = [];
  const f = new Feeder((l) => got.push(l.length), 0);
  const bytes = new Uint8Array(new Float32Array([1, 2, 3, 4]).buffer); // 2 frames
  f.data(bytes.slice(0, 5), 10);
  expect(got).toEqual([]);
  f.data(bytes.slice(5), 20);
  expect(got).toEqual([2]);
  f.tick(100); // not stalled yet
  expect(got).toEqual([2]);
  f.tick(1020); // one second without data
  expect(got[1]).toBeGreaterThan(40000);
  expect(got[1]).toBeLessThan(50000);
});

/** A fake EasyEffects: the instances' properties in memory, the same line protocol. */
function fakeEe(ids: number[]) {
  const props = new Map<string, string>();
  const t: Transport = async (lines, replies) => {
    const out: string[] = [];
    for (const l of lines) {
      const m = /^(set|get)_property:output:equalizer:(\d+):(.+?)(?::([^:\n]+))?\n$/.exec(l);
      if (!m) continue;
      if (!ids.includes(Number(m[2]))) { if (m[1] === "get") out.push("error_plugin_not_found"); continue; }
      const key = `${m[2]}:${m[3]!.replace(/:([^:]+)$/, "")}`;
      if (m[1] === "set") { const i = l.lastIndexOf(":"); props.set(`${m[2]}:${l.slice(`set_property:output:equalizer:${m[2]}:`.length, i)}`, l.slice(i + 1, -1)); } else out.push(props.get(key) ?? "0");
    }
    return out.slice(0, replies);
  };
  return { props, t };
}

const table: GlobalTable = { v: 1, referenceLufs: -18, filters: [{ type: "pk", freq: 100, q: 1 }], minDb: -100, stepDb: 50, rows: [[-3, 1, 2], [-3, 1, 2]] };

test("controller against a fake EasyEffects: setup problem, enable, EQ written, flat on disable", async () => {
  const dir = mkdtempSync(join(tmpdir(), "dreepy-global-"));
  try {
    const one = fakeEe([0]);
    const c1 = new GlobalController({ dataDir: dir, transport: one.t, socketId: () => "1", capture: () => ({ stop() {}, running: true, error: null }), volumeDb: () => -20 });
    await c1.set({ enabled: true });
    expect(c1.status()).toMatchObject({ enabled: false, active: false, problem: NEED_SECOND });
    expect(one.props.size).toBe(0); // the user's only Equalizer is never touched

    const two = fakeEe([0, 1]);
    const c = new GlobalController({ dataDir: dir, transport: two.t, socketId: () => "1", capture: () => ({ stop() {}, running: true, error: null }), volumeDb: () => -20 });
    expect(c.setTable(table)).toBeNull();
    expect(c.setTable({ ...table, v: 2 })).toContain("v must be 1");
    await c.start();
    await c.set({ enabled: true, loudness: false });
    expect(c.status()).toMatchObject({ enabled: true, active: true, loudness: false, eq: true, lufs: null });
    await (c as unknown as { tick(): Promise<void> }).tick();
    expect(two.props.get("1:outputGain")).toBe("-3"); // evened out: gain from the row, no peak known: min(-3, -1)
    expect(two.props.get("1:left:band0Gain")).toBe("2");
    expect([...two.props.keys()].some((k) => k.startsWith("0:"))).toBe(false);
    expect(JSON.parse(readFileSync(join(dir, "global.json"), "utf8"))).toMatchObject({ enabled: true, loudness: false });
    await c.set({ enabled: false });
    expect(two.props.get("1:outputGain")).toBe("0");
    expect(two.props.get("1:left:band0Type")).toBe("0");
    await c.shutdown();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the socket transport", async () => {
  const dir = mkdtempSync(join(tmpdir(), "dreepy-ee-"));
  const path = join(dir, "EasyEffectsServer");
  const server = createServer((s) => s.on("data", (d) => { for (const l of d.toString().split("\n").filter(Boolean)) if (l.startsWith("get_")) s.write("32\n"); }));
  try {
    await new Promise<void>((res, rej) => { server.once("error", rej); server.listen(path, res); });
    expect(await unixTransport(path)([probeLine(1)], 1)).toEqual(["32"]);
    await expect(unixTransport(join(dir, "none"))([probeLine(1)], 1)).rejects.toMatchObject({ kind: "down" });
  } finally { server.close(); rmSync(dir, { recursive: true, force: true }); }
});
