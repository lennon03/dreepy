import { describe, expect, test } from "bun:test";
import { DEFAULT_SETTINGS } from "./defaults";
import { buildGlobalTable } from "./global";
import { borrowLoud, heardDb, loudPath, loudReason, percentOfLoud, resetLoud, setLoudGain, thisIsLoud } from "./loud";
import { computeLevel, flatAt, unreadSystemDb } from "./math";
import { addProfile, duplicateProfile, forkBuiltin, removeProfile, stored, switchProfile } from "./profiles";
import { cleanSettings } from "./settings";
import { KNOWN_GEAR } from "./test-settings";
import type { LevelInput, Settings } from "./types";

const SONGS: LevelInput["track"][] = [{ trackGainDb: 0 }, { trackGainDb: -8.8, loudnessLufs: -9.2 }, { trackGainDb: 7.8, loudnessLufs: -25.8 }, { trackGainDb: 2, loudnessLufs: -24 }, null];
const level = (s: Settings, track: LevelInput["track"] = SONGS[0]!, windows = unreadSystemDb(s), peakDb?: number) =>
  computeLevel({ settings: s, windowsVolumeDb: windows, track, sampleRate: 48000, peakDb });
/** Everything the audio chain multiplies the song by, besides the boost. */
const loudness = (r: ReturnType<typeof level>) => r.replayGainDb + r.playerVolumeDb + r.capCutDb + r.clipCutDb;
const boost = (r: ReturnType<typeof level>) => Math.max(0, ...r.groups.map((g) => Math.abs(g.boostDb)));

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

describe("This is loud", () => {
  test("what plays becomes 100 % at the same loudness, boost 0, player at full, and undo puts it all back", () => {
    for (const [name, s] of setups()) for (const track of SONGS) for (const windows of [unreadSystemDb(s), -3, -20]) {
      const before = level(s, track, windows), was = JSON.stringify(s);
      const undo = thisIsLoud(s, before, { ownVolume: true, systemDb: windows });
      const after = level(s, track, windows);
      const tag = `${name}, ${JSON.stringify(track)}, system ${windows.toFixed(1)}`;
      expect([tag, Math.abs(loudness(after) - loudness(before)) < 0.02]).toEqual([tag, true]);
      expect([tag, boost(after) < 0.02]).toEqual([tag, true]);
      expect([tag, percentOfLoud(heardDb(s, after))]).toEqual([tag, 100]);
      if (JSON.parse(was).preampDb + before.playerVolumeDb + before.capCutDb + before.clipCutDb >= -30) expect([tag, s.playerVolumeDb]).toEqual([tag, 0]);
      undo();
      expect([tag, JSON.stringify(s)]).toEqual([tag, was]);
    }
  }, 30_000);

  test("undo after the volume was turned down does not turn it back up", () => {
    const s = { ...structuredClone(DEFAULT_SETTINGS), playerVolumeDb: -15 };
    const undo = thisIsLoud(s, level(s), { ownVolume: true });
    s.playerVolumeDb = -30;
    const heard = loudness(level(s));
    undo();
    expect([s.preampDb, s.playerVolumeDb]).toEqual([0, -45]);
    expect(loudness(level(s))).toBeCloseTo(heard, 6);
  });

  test("on the default gear it really moves loud: a quieter volume called loud loses its boost", () => {
    const s = structuredClone(DEFAULT_SETTINGS);
    s.playerVolumeDb = -10;
    expect(boost(level(s))).toBeGreaterThan(3);
    thisIsLoud(s, level(s), { ownVolume: true });
    expect([s.preampDb, s.playerVolumeDb, flatAt(s)]).toEqual([-10, 0, 80]);
    expect(boost(level(s))).toBe(0);
    s.playerVolumeDb = -10; // turning down from there boosts as turning down from full did
    expect(boost(level(s))).toBeGreaterThan(3);
  });

  test("the markers keep what they are to each other, and it is remembered through the settings cleaner", () => {
    const s = structuredClone(KNOWN_GEAR);
    s.playerVolumeDb = -15;
    const gaps = (x: Settings) => x.markers.map((m) => Math.round((flatAt(x) - m.db) * 100) / 100);
    const was = gaps(s);
    thisIsLoud(s, level(s, SONGS[0]!, -6), { ownVolume: true, systemDb: -6 });
    expect(gaps(s)).toEqual(was);
    expect(cleanSettings(JSON.parse(JSON.stringify(s))).gear.loud).toEqual(s.gear.loud!);
  });

  test("outside the player the volume stays where it is, also with a system volume that is turned down", () => {
    for (const systemDb of [unreadSystemDb(DEFAULT_SETTINGS), -16]) {
      const s = { ...structuredClone(DEFAULT_SETTINGS), playerVolumeDb: -12 }, before = level(s, SONGS[0]!, systemDb);
      thisIsLoud(s, before, { systemDb });
      expect(s.playerVolumeDb).toBe(-12);
      expect(loudness(level(s, SONGS[0]!, systemDb))).toBeCloseTo(loudness(before), 1);
      expect(boost(level(s, SONGS[0]!, systemDb))).toBeLessThan(0.02);
    }
  });

  test("another gain while setting it keeps the boost at 0, and Reset goes back at the same loudness", () => {
    const s = structuredClone(DEFAULT_SETTINGS);
    s.playerVolumeDb = -20;
    const first = level(s), markers = JSON.stringify(s.markers);
    thisIsLoud(s, first, { ownVolume: true });
    setLoudGain(s, -8);
    expect(boost(level(s))).toBeLessThan(0.02);
    setLoudGain(s, -20);
    resetLoud(s);
    expect([s.preampDb, s.playerVolumeDb, JSON.stringify(s.markers), s.gear.loud]).toEqual([0, -20, markers, undefined]);
    expect(loudness(level(s))).toBeCloseTo(loudness(first), 6);
  });

  test("the helper's table follows: at the volume called loud it boosts nothing", () => {
    const s = structuredClone(DEFAULT_SETTINGS);
    thisIsLoud(s, level(s, SONGS[0]!, -14), { systemDb: -14 });
    const table = buildGlobalTable(s);
    if (typeof table === "string") throw new Error(table);
    const at = (x: number) => table.rows[Math.round((x - table.minDb) / table.stepDb)]!.slice(2);
    expect(Math.max(...at(-14 + table.referenceLufs))).toBeLessThan(0.05);
    expect(Math.max(...at(-24 + table.referenceLufs))).toBeGreaterThan(3);
  });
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
    s.playerVolumeDb = -10;
    thisIsLoud(s, level(s, SONGS[0]!, -12), { ownVolume: true, systemDb: -12 });
    const p = loudPath(s, level(s, SONGS[0]!, -12), -12);
    expect(p.steps.map((x) => [x.id, x.db])).toContainEqual(["system", 0]);
    expect(p.steps.find((x) => x.id === "song")!.db - 0).toBeCloseTo(-s.preampDb + 0, 0);
    expect(p.heard).toBe(0);
  });

  test("a song at its ceiling says so, with the true peak when it is known", () => {
    const s = structuredClone(DEFAULT_SETTINGS), quiet = SONGS[2]!;
    const r = level(s, quiet);
    expect(r.clipCutDb).toBeCloseTo(-7.8, 6);
    expect(loudReason(s, r, null)).toBe("This song cannot go louder");
    expect(loudPath(s, r, null).steps.at(-1)).toMatchObject({ id: "ceiling", db: -7.8 });
    expect(level(s, quiet, 0, -3).clipCutDb).toBeGreaterThan(level(s, quiet, 0).clipCutDb + 2.9);
    expect(level(s, quiet, 0, -10).clipCutDb).toBe(0);
  });

  test("the system volume turned down says so", () => {
    const s = structuredClone(DEFAULT_SETTINGS);
    s.playerVolumeDb = -10;
    expect(loudReason(s, level(s, SONGS[0]!, -16), -16)).toBe("System volume is turned down");
    s.playerVolumeDb = 0;
    expect(loudReason(s, level(s), null)).toBe("");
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

  test("its own loud stays its own, and saying loud over a borrowed one keeps it", () => {
    const s = two();
    to(s, (s) => switchProfile(s, builtin(s)));
    thisIsLoud(s, level(s));
    expect(s.gear.loud!.borrowed).toBeUndefined();
    const own = out(s);
    to(s, (s) => switchProfile(s, "a"));
    to(s, (s) => switchProfile(s, builtin(s)));
    expect(out(s)).toBe(own);
    expect(s.gear.loud!.borrowed).toBeUndefined();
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
