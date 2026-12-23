// The "Amount" over all volume groups is gone: a saved one goes into the groups' gains and every level sounds as before.
import { describe, expect, test } from "bun:test";
import { BUILTIN_ID, DEFAULT_GROUPS, DEFAULT_SETTINGS } from "./defaults";
import { computeLevel, unreadSystemDb } from "./math";
import { addProfile, foldAmount, stored, switchProfile } from "./profiles";
import { cleanSettings } from "./settings";
import type { Settings } from "./types";

/** An own profile (or the built-in one) with this amount, as saved. */
function saved(amount: number, own = true): Settings {
  const s = structuredClone(DEFAULT_SETTINGS);
  if (own) addProfile(s, "a");
  s.boostAmount = amount;
  return s;
}
const load = (s: Settings) => cleanSettings(JSON.parse(JSON.stringify(stored(s))));
/** Every filter's gain at several volumes. */
const heard = (s: Settings) => [0, -6, -12, -20, -35, -60].flatMap((playerVolumeDb) =>
  computeLevel({ settings: { ...s, playerVolumeDb }, windowsVolumeDb: unreadSystemDb(s), track: { trackGainDb: -4 }, sampleRate: 48000 }).groups.flatMap((g) => g.filters.map((f) => f.gainDb)));
const same = (a: number[], b: number[]) => { expect(a.length).toBe(b.length); a.forEach((x, i) => expect(x).toBeCloseTo(b[i]!, 9)); };

describe("the amount folded into the groups", () => {
  for (const amount of [0.05, 0.5, 0.95, 1.2, 1.5]) test(`${amount}: the same sound, and no amount left`, () => {
    const before = saved(amount), s = load(before);
    same(heard(s), heard(before));
    expect([s.boostAmount, s.profiles.find((p) => p.id === "a")!.boostAmount, s.volumeEqEnabled]).toEqual([1, 1, true]);
    same(heard(load(s)), heard(before)); // once
  });

  test("in every profile", () => {
    const s = saved(0.5);
    addProfile(s, "b");
    s.boostAmount = 1.3;
    const before = structuredClone(s), after = load(s);
    for (const id of ["a", "b", "a"]) {
      switchProfile(before, id);
      switchProfile(after, id);
      same(heard(after), heard(before));
      expect(after.boostAmount).toBe(1);
    }
  });

  test("about 0: the boost is off and the groups are kept", () => {
    const s = load(saved(0.01));
    expect([s.volumeEqEnabled, s.boostAmount]).toEqual([false, 1]);
    expect(s.groups).toEqual(saved(0).groups);
  });

  test("a gain that would pass 20 dB: the amount stays in effect", () => {
    const before = saved(1.5);
    before.groups[0]!.filters[0]!.gainDb = 18;
    const s = load(before);
    expect([s.boostAmount, s.groups[0]!.filters[0]!.gainDb]).toEqual([1.5, 18]);
    same(heard(s), heard(before));
  });

  test("the built-in profile in use: what it held moves to a profile of its own", () => {
    const before = saved(0.5, false), s = load(before);
    same(heard(s), heard(before));
    expect([s.profileId, s.boostAmount, s.profiles[0]!.boostAmount]).toEqual(["p-amount", 1, 1]);
    expect(s.profiles[0]!.groups).toEqual(DEFAULT_GROUPS);
    expect(load(s).profiles.length).toBe(2);
  });

  test("the built-in profile not in use keeps its amount until it is", () => {
    const s = saved(0.5, false);
    addProfile(s, "a");
    const before = structuredClone(s), after = load(s);
    expect(after.profiles.find((p) => p.id === BUILTIN_ID)!.boostAmount).toBe(0.5);
    switchProfile(before, BUILTIN_ID);
    switchProfile(after, BUILTIN_ID);
    same(heard(after), heard(before));
    const next = load(after);
    same(heard(next), heard(before));
    expect([next.profileId, next.boostAmount]).toEqual(["p-amount", 1]);
  });

  test("the Magic finder's ease is never kept", () => {
    const s = saved(1);
    s.boostEase = 0.4;
    expect(load(s).boostEase).toBeUndefined();
    expect(Math.max(...heard(s))).toBeCloseTo(Math.max(...heard(load(s))) * 0.4, 9);
  });

  test("moving a slider folds first, and may cut only what a filter cannot hold", () => {
    const s = saved(1.5);
    s.groups[0]!.filters[0]!.gainDb = 18;
    expect(foldAmount(s, true)).toBe(true);
    expect([s.boostAmount, s.groups[0]!.filters[0]!.gainDb]).toEqual([1, 20]);
  });
});
