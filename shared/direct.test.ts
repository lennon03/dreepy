import { describe, expect, test } from "bun:test";
import { PLAYER_MIN_DB } from "./defaults";
import { DIRECT_OFF, directStep, heardTime, liveVolume, nextGain, openGain, quieterThanFull, standIn, takeoverGiveBack, type DirectEffect, type DirectEvent, type DirectState, type Hardware } from "./direct";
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
    expect(r.names).toEqual(["block", "block", "connect", "send:open", "send:play", "send:flush", "send:idle", "pause", "send:close", "disconnect", "unblock"]);
    expect(r.s).toEqual(DIRECT_OFF);
  });
  test("a dropped connection or an unplugged device pauses, says so and keeps the speakers blocked; the next play tries again", () => {
    const open = run([{ type: "choose" }, { type: "engage" }, { type: "opened" }]).s;
    const lost = run([{ type: "failed", message: "gone" }], open);
    expect(lost.names).toEqual(["pause", "disconnect", "say"]);
    expect(lost.s.phase).toBe("lost");
    expect(run([{ type: "play" }, { type: "flush" }, { type: "idle", drain: true }, { type: "opened" }], lost.s).all).toEqual([]);
    expect(run([{ type: "engage" }, { type: "opened" }], lost.s).names).toEqual(["block", "connect", "send:open"]);
  });
  test("whatever happens, the speakers come back only by leaving, paused first", () => {
    const events: DirectEvent[] = [{ type: "choose" }, { type: "engage" }, { type: "opened" }, { type: "play" }, { type: "idle", drain: false }, { type: "flush" }, { type: "failed", message: "x" }, { type: "leave" }];
    let seed = 7;
    for (let run_ = 0; run_ < 2000; run_++) {
      let s = DIRECT_OFF, blocked = false;
      for (let i = 0; i < 30; i++) {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        const e = events[(seed >> 16) % events.length]!;
        const [next, fx] = directStep(s, e);
        const names = fx.map((f) => f.do);
        if (names.includes("block")) blocked = true;
        if (names.includes("unblock")) { expect(e.type).toBe("leave"); expect(names.indexOf("pause")).toBeLessThan(names.indexOf("unblock")); blocked = false; }
        s = next;
        expect(blocked).toBe(s.phase !== "off");
      }
    }
  });
});

const sys = (db: number, muted = false, scalar = 0.5) => ({ available: true, db, maxDb: 0, minDb: -96, scalar, muted });
const unreadable = { ...sys(0), available: false };
const hw = (volume: boolean | null, mute: boolean | null): Hardware => ({ volume, mute });

describe("who applies the system volume", () => {
  test("the decision table: hardware volume and mute, each yes, no or unknown", () => {
    for (const [volume, db] of [[true, 0], [false, -18], [null, -40]] as const)
      for (const mute of [true, false, null]) {
        const s = openGain(hw(volume, mute), sys(-18));
        expect([s.gain.db, s.gain.mute, s.quiet, liveVolume(s).by]).toEqual([db, false, volume === null, volume ? "dac" : "dreepy"]);
        // muted: by the device only when it can
        expect(openGain(hw(volume, mute), sys(-18, true)).gain).toEqual({ db, mute: mute !== true });
      }
  });
  test("an unreadable volume plays at -40 dB, whatever the device can, and says why", () => {
    for (const volume of [true, false, null])
      for (const system of [null, unreadable, sys(NaN)]) {
        const s = openGain(hw(volume, volume), system);
        expect([s.gain, s.quiet, liveVolume(s).system]).toEqual([{ db: -40, mute: false }, true, null]);
        // and stays quiet for that opening, also when a later reading works
        expect(nextGain(s, sys(0)).gain.db).toBe(-40);
        expect(nextGain(s, sys(-70)).gain.db).toBe(-70);
        expect(nextGain(s, sys(0, true)).gain.mute).toBe(volume !== true);
      }
  });
  test("never above 0 dB, quiet never louder than the system volume, 0 % is silent", () => {
    expect(openGain(hw(false, false), sys(6)).gain.db).toBe(0);
    expect(openGain(hw(null, null), sys(-60)).gain.db).toBe(-60);
    expect(openGain(hw(false, false), sys(-65, false, 0)).gain.mute).toBe(true);
    expect(openGain(hw(true, false), sys(-65, false, 0)).gain.mute).toBe(false); // the device's own
  });
  test("a changing volume is followed; a reading that fails changes nothing; a new opening decides anew", () => {
    let s = openGain(hw(false, false), sys(-18));
    s = nextGain(s, sys(-30));
    expect(s.gain.db).toBe(-30);
    for (const bad of [null, unreadable]) expect(nextGain(s, bad)).toBe(s);
    expect(nextGain(s, sys(-3)).gain.db).toBe(-3);
    expect(nextGain(s, sys(-30, true)).gain.mute).toBe(true);
    const dac = openGain(hw(true, true), sys(-18));
    expect(nextGain(dac, sys(-50, true)).gain).toEqual({ db: 0, mute: false });
    expect(openGain(hw(false, false), s.system).gain.db).toBe(-30);
  });
  test("Linux, the device's own sink gone: the default one is followed down and back, never above the last own reading", () => {
    const own = sys(-18), first = sys(-10);
    expect(standIn(own, first, first)).toMatchObject({ db: -18, muted: false });
    expect(standIn(own, first, sys(-16)).db).toBe(-24);
    expect(standIn(own, first, sys(0)).db).toBe(-18);
    expect(standIn(own, first, sys(-10, true)).muted).toBe(true);
    expect(standIn(own, sys(-10, true), sys(-10, true)).muted).toBe(false); // muted before: another device's business
  });
});

describe("a takeover left by a test build is given back once", () => {
  const record = (over: object) => JSON.stringify({ before: -6, set: -24, now: -24, system: -18, muted: false, ...over });
  test("by the old rule", () => {
    expect(takeoverGiveBack(record({}), sys(-18))).toBe(-6); // untouched: what it was
    expect(takeoverGiveBack(record({ now: -30 }), sys(-18))).toBe(-12); // turned down stays down
    expect(takeoverGiveBack(record({ now: 0 }), sys(-18))).toBe(0);
    expect(takeoverGiveBack(record({}), sys(-10))).toBe(-14);
    expect(takeoverGiveBack(record({}), null)).toBe(-24); // unreadable: not raised
    expect(takeoverGiveBack(record({}), sys(-18, true))).toBe(-24);
    expect(takeoverGiveBack(record({ now: PLAYER_MIN_DB }), sys(-18))).toBe(PLAYER_MIN_DB);
  });
  test("nothing usable: nothing", () => {
    for (const bad of [null, "", "{", "3", '{"before":0}', record({ now: 5 }), record({ system: "x" })]) expect(takeoverGiveBack(bad, sys(0))).toBeNull();
  });
  test("never louder than just heard, and never above before entering by giving back", () => {
    const dbs = [0, -3, -20, -44], readings = [null, sys(0), sys(-15), sys(-70)];
    for (const before of dbs) for (const then of [null, 0, -15, -70]) for (const now of dbs) for (const is of readings) {
      const out = takeoverGiveBack(record({ before, set: now, now, system: then }), is)!;
      if (is) expect(out + is.db).toBeLessThanOrEqual(now + 1e-5);
      if (then !== null && is && out > now) expect(out + is.db).toBeLessThanOrEqual(before + then + 1e-5);
    }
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
