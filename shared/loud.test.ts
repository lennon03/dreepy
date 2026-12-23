import { describe, expect, test } from "bun:test";
import { DEFAULT_SETTINGS } from "./defaults";
import { borrowLoud, heardDb, loudPath, percentOfLoud } from "./loud";
import { computeLevel, unreadSystemDb } from "./math";
import { addProfile, duplicateProfile, forkBuiltin, removeProfile, stored, switchProfile } from "./profiles";
import { cleanSettings } from "./settings";
import { KNOWN_GEAR } from "./test-settings";
import type { LevelInput, Settings } from "./types";

const SONGS: LevelInput["track"][] = [{ trackGainDb: 0 }, { trackGainDb: -8.8, loudnessLufs: -9.2 }, { trackGainDb: 7.8, loudnessLufs: -25.8 }, { trackGainDb: 2, loudnessLufs: -24 }, null];
const level = (s: Settings, track: LevelInput["track"] = SONGS[0]!, windows = unreadSystemDb(s), peakDb?: number) =>
  computeLevel({ settings: s, windowsVolumeDb: windows, track, sampleRate: 48000, peakDb });
/** Everything the audio chain multiplies the song by, besides the boost. */
const loudness = (r: ReturnType<typeof level>) => r.replayGainDb + r.playerVolumeDb + r.capCutDb + r.clipCutDb;

const setups = (): [string, Settings][] => {
  const out: [string, Settings][] = [];
  for (const [name, base] of [["default gear", DEFAULT_SETTINGS], ["exact gear", KNOWN_GEAR]] as const)
    for (const preampDb of [-20, -10, 0, 6]) for (const playerVolumeDb of [0, -12, -40])
      out.push([`${name}, gain ${preampDb}, volume ${playerVolumeDb}`, { ...structuredClone(base), preampDb, playerVolumeDb }]);
  return out;
};

test("percent of loud: the volume slider's scale, about half as loud is 50 %", () => {
  expect(percentOfLoud(0)).toBe(100);
  expect(percentOfLoud(-10)).toBe(49);
  expect(percentOfLoud(10)).toBe(200);
  expect(percentOfLoud(-200)).toBe(1);
});

test("a loud that an older version saved is kept by the settings cleaner, with its preamp", () => {
  const s = structuredClone(KNOWN_GEAR);
  s.preampDb = -12;
  s.gear.loud = { systemDb: -6, gainDb: 0, shiftDb: -12 };
  const c = cleanSettings(JSON.parse(JSON.stringify(s)));
  expect([c.preampDb, c.gear.loud]).toEqual([-12, s.gear.loud]);
});

describe("why this loud", () => {
  test("the steps add up to what is heard, also as shown", () => {
    for (const [name, s] of setups()) for (const track of SONGS.slice(0, 4)) for (const systemDb of [null, -3, -20]) {
      const r = level(s, track, systemDb ?? unreadSystemDb(s)), p = loudPath(s, r, systemDb);
      const sum = p.steps.reduce((a, x) => a + Math.round(x.db * 10), 0);
      const tag = `${name}, ${JSON.stringify(track)}, ${systemDb}`;
      expect([tag, sum]).toEqual([tag, Math.round(p.heard * 10)]);
      expect([tag, Math.abs(p.heard - heardDb(s, r)) <= 0.051]).toEqual([tag, true]);
    }
  }, 30_000);

  test("rows that do not apply are left out", () => {
    const s = structuredClone(DEFAULT_SETTINGS);
    expect(loudPath(s, level(s), null).steps.map((x) => x.id)).toEqual(["song", "even", "volume"]);
    s.preampDb = -10;
    expect(loudPath(s, level(s), -20).steps.map((x) => x.id)).toEqual(["song", "even", "loud", "system", "volume"]);
  });

  test("the song's own loudness and its evening out", () => {
    const s = structuredClone(DEFAULT_SETTINGS);
    const p = loudPath(s, level(s, SONGS[1]!), null);
    expect(p.steps.slice(0, 2).map((x) => x.db)).toEqual([8.8, -8.8]);
    expect(p.heard).toBe(0);
  });

  test("after loud is set, the system volume it was set at counts as 0", () => {
    const s = structuredClone(DEFAULT_SETTINGS);
    s.preampDb = -10;
    s.gear.loud = { systemDb: -12, gainDb: 0, shiftDb: -10 };
    expect(loudPath(s, level(s, SONGS[0]!, -12), -12).steps.map((x) => [x.id, x.db])).toContainEqual(["system", 0]);
  });

  test("a song at its ceiling says so, with the true peak when it is known", () => {
    const s = structuredClone(DEFAULT_SETTINGS), quiet = SONGS[2]!;
    const r = level(s, quiet);
    expect(r.clipCutDb).toBeCloseTo(-7.8, 6);
    expect(loudPath(s, r, null).steps.at(-1)).toMatchObject({ id: "ceiling", db: -7.8 });
    expect(level(s, quiet, 0, -3).clipCutDb).toBeGreaterThan(level(s, quiet, 0).clipCutDb + 2.9);
    expect(level(s, quiet, 0, -10).clipCutDb).toBe(0);
  });

  test("the system volume turned down has a step", () => {
    const s = structuredClone(DEFAULT_SETTINGS);
    s.playerVolumeDb = -10;
    expect(loudPath(s, level(s, SONGS[0]!, -16), -16).steps.find((x) => x.id === "system")!.db).toBeLessThan(-1);
    expect(loudPath(s, level(s), null).steps.map((x) => x.id)).not.toContain("system");
  });
});

describe("switching where there is no player volume (Browser, Whole computer)", () => {
  /** What the chain does to a song besides the boost, player at 0 dB as there. */
  const out = (s: Settings) => Math.round(loudness(level({ ...s, playerVolumeDb: 0 })) * 100) / 100 + 0;
  const to = (s: Settings, change: (s: Settings) => void) => { const from = structuredClone(s); change(s); if (from.profileId !== s.profileId) borrowLoud(from, s); };
  /** "a" has its loud at -20 dB; the built-in one has none and is at 0 dB. "a" is in use. */
  const two = () => {
    const s = structuredClone(DEFAULT_SETTINGS);
    addProfile(s, "a");
    s.preampDb = -20; s.gear.flatAtDb -= 20;
    s.gear.loud = { systemDb: null, gainDb: 0, shiftDb: -20 };
    return s;
  };
  const builtin = (s: Settings) => s.profiles[0]!.id;

  test("a profile without its own loud takes the one in use, and there and back is the first sound", () => {
    const s = two(), first = out(s), was = stored(s);
    const plain = structuredClone(s);
    switchProfile(plain, builtin(s));
    expect(out(plain) - first).toBeCloseTo(20, 6); // before: 20 dB louder
    to(s, (s) => switchProfile(s, builtin(s)));
    expect(out(s)).toBe(first);
    expect(s.preampDb).toBe(-20);
    expect(s.gear.loud!.borrowed).toBe(true);
    // what is saved for the built-in profile stays as it was, also through a reload
    expect(stored(s).profiles[0]).toEqual(was.profiles[0]!);
    const loaded = cleanSettings(JSON.parse(JSON.stringify(stored(s))));
    expect(out(loaded)).toBe(first);
    expect(stored(loaded).profiles[0]).toEqual(was.profiles[0]!);
    to(loaded, (s) => switchProfile(s, "a"));
    expect(out(loaded)).toBe(first);
    expect(loaded.gear).toEqual(two().gear);
    expect(loaded.markers).toEqual(two().markers);
    expect(loaded.profiles[0]).toEqual(was.profiles[0]!);
  });

  test("new, copied and removed profiles are no louder either", () => {
    for (const change of [(s: Settings) => addProfile(s, "n"), (s: Settings) => duplicateProfile(s, "n"), (s: Settings) => removeProfile(s)]) {
      const s = two(), first = out(s);
      to(s, change);
      expect(out(s)).toBeLessThanOrEqual(first);
      to(s, (s) => switchProfile(s, builtin(s)));
      expect(out(s)).toBeLessThanOrEqual(first);
    }
  });

  test("a borrowed loud goes on to the next profile without one", () => {
    const s = two();
    addProfile(s, "b");
    switchProfile(s, "a");
    to(s, (s) => switchProfile(s, builtin(s)));
    to(s, (s) => switchProfile(s, "b"));
    expect(s.preampDb).toBe(-20);
    expect(s.profiles[0]!.preampDb).toBe(0);
    expect(s.profiles[0]!.gear.loud).toBeUndefined();
  });

  test("a preamp changed on a borrowing profile is kept", () => {
    const s = two();
    to(s, (s) => switchProfile(s, builtin(s)));
    s.preampDb = -12;
    to(s, (s) => switchProfile(s, "a"));
    expect(s.profiles[0]!.preampDb).toBe(-12);
    to(s, (s) => switchProfile(s, builtin(s)));
    expect(s.preampDb).toBe(-12);
  });

  test("without a loud anywhere only a louder preamp is held back", () => {
    const s = structuredClone(DEFAULT_SETTINGS);
    addProfile(s, "a");
    s.preampDb = -6;
    to(s, (s) => switchProfile(s, builtin(s)));
    expect(s.preampDb).toBe(-6); // before: 0, 6 dB louder
    to(s, (s) => switchProfile(s, "a"));
    expect(s.preampDb).toBe(-6);
    expect(s.gear.loud).toBeUndefined();
    s.preampDb = 0;
    s.profiles[0]!.preampDb = -6;
    to(s, (s) => switchProfile(s, builtin(s)));
    expect(s.preampDb).toBe(-6); // quieter: its own stays
    expect(s.gear.loud).toBeUndefined();
  });

  test("the built-in profile is not forked by it", () => {
    const s = two();
    to(s, (s) => switchProfile(s, builtin(s)));
    expect(forkBuiltin(s, "f")).toBe(false);
  });
});
