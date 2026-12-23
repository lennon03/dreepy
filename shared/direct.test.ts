import { describe, expect, test } from "bun:test";
import { PLAYER_MIN_DB } from "./defaults";
import { DIRECT_OFF, directStep, heardTime, quieterThanFull, volumeOnEntering, type DirectEffect, type DirectEvent, type DirectState } from "./direct";
import { Tap } from "./direct-tap";

function run(events: DirectEvent[], from: DirectState = DIRECT_OFF) {
  let s = from;
  const all: DirectEffect[] = [];
  for (const e of events) { const [next, fx] = directStep(s, e); s = next; all.push(...fx); }
  return { s, all, names: all.map((f) => (f.do === "send" ? `send:${f.cmd}` : f.do)) };
}

describe("Direct to DAC, step by step", () => {
  test("choose, first play, pause, seek, leave", () => {
    const r = run([{ type: "choose" }, { type: "engage" }, { type: "opened" }, { type: "play" }, { type: "flush" }, { type: "idle", drain: false }, { type: "leave" }]);
    expect(r.names).toEqual(["block", "block", "connect", "shift-volume", "send:open", "send:play", "send:flush", "send:idle", "pause", "send:close", "disconnect", "unblock"]);
    expect(r.s).toEqual(DIRECT_OFF);
  });
  test("a dropped connection or an unplugged device pauses, says so and keeps the speakers blocked; the next play tries again", () => {
    const open = run([{ type: "choose" }, { type: "engage" }, { type: "opened" }]).s;
    const lost = run([{ type: "failed", message: "gone" }], open);
    expect(lost.names).toEqual(["pause", "disconnect", "say"]);
    expect(lost.s.phase).toBe("lost");
    expect(run([{ type: "play" }, { type: "flush" }, { type: "idle", drain: true }, { type: "opened" }], lost.s).all).toEqual([]);
    // the volume is taken over once, not again
    expect(run([{ type: "engage" }, { type: "opened" }], lost.s).names).toEqual(["block", "connect", "send:open"]);
  });
  test("whatever happens, the speakers come back only by leaving, paused first", () => {
    const events: DirectEvent[] = [{ type: "choose" }, { type: "engage" }, { type: "opened" }, { type: "play" }, { type: "idle", drain: false }, { type: "flush" }, { type: "failed", message: "x" }, { type: "leave" }];
    let seed = 7;
    for (let run_ = 0; run_ < 2000; run_++) {
      let s = DIRECT_OFF, blocked = false, shifts = 0;
      for (let i = 0; i < 30; i++) {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        const e = events[(seed >> 16) % events.length]!;
        const [next, fx] = directStep(s, e);
        const names = fx.map((f) => f.do);
        if (names.includes("block")) blocked = true;
        if (names.includes("unblock")) { expect(e.type).toBe("leave"); expect(names.indexOf("pause")).toBeLessThan(names.indexOf("unblock")); blocked = false; shifts = 0; }
        if (names.includes("shift-volume")) shifts++;
        expect(shifts).toBeLessThanOrEqual(1);
        s = next;
        expect(blocked).toBe(s.phase !== "off");
      }
    }
  });
});

describe("the volume on entering", () => {
  const sys = (db: number, muted = false) => ({ available: true, db, maxDb: 0, muted });
  test("Dreepy's volume takes the system volume over: what is heard stays the same", () => {
    expect(volumeOnEntering(0, sys(-18))).toBe(-18);
    expect(volumeOnEntering(-12, sys(-18))).toBe(-30);
    expect(volumeOnEntering(-12, sys(0))).toBe(-12);
  });
  test("never louder, whatever is read", () => {
    for (const player of [0, -5, -30, PLAYER_MIN_DB, NaN, 12])
      for (const system of [null, sys(-90), sys(6), sys(-10, true), { available: false, db: 0, maxDb: 0, muted: false }, sys(NaN)])
        expect(volumeOnEntering(player, system)).toBeLessThanOrEqual(Number.isFinite(player) ? Math.min(0, player) : PLAYER_MIN_DB);
  });
  test("muted stays muted, and an unreadable volume means quiet", () => {
    expect(volumeOnEntering(0, sys(-3, true))).toBe(PLAYER_MIN_DB);
    expect(volumeOnEntering(0, null)).toBe(-40);
    expect(volumeOnEntering(-50, null)).toBe(-50);
  });
});

test("the guard: anything below full level counts as quieter", () => {
  const full = { playerDb: 0, replayGainDb: 0, cutDb: 0, systemDb: 0 };
  expect(quieterThanFull(full)).toBe(false);
  expect(quieterThanFull({ ...full, replayGainDb: 2 })).toBe(false);
  for (const g of [{ playerDb: -10 }, { replayGainDb: -7 }, { cutDb: -3 }, { systemDb: -20 }, { silent: true }]) expect(quieterThanFull({ ...full, ...g })).toBe(true);
});

test("the position heard lags the element while it plays, and never goes before a start or a jump", () => {
  expect(heardTime(10, 0.13, true, 0)).toBeCloseTo(9.87, 6);
  expect(heardTime(10, 0.13, false, 0)).toBe(10);
  expect(heardTime(60.05, 0.13, true, 60)).toBe(60); // just jumped to 60
  expect(heardTime(0.05, 0.13, true, 0)).toBe(0);
  expect(heardTime(5, 0.13, true, 60)).toBeCloseTo(5, 6); // jumped back since
});

test("the worklet's chunks: every frame once, in order", () => {
  const tap = new Tap(480), got: number[] = [];
  let n = 0;
  for (let q = 0; q < 100; q++) {
    const left = Float32Array.from({ length: 128 }, (_, i) => n + i), right = left.map((x) => -x);
    n += 128;
    tap.push(left, right, (c) => { expect(c.length).toBe(960); got.push(...c); });
  }
  expect(got.length).toBe(Math.floor((n / 480)) * 960);
  got.forEach((x, i) => expect(x).toBe(i % 2 ? -((i - 1) / 2) : i / 2));
});
