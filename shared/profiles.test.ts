import { expect, test } from "bun:test";
import { DEFAULT_SETTINGS } from "./defaults";
import { addProfile, removeProfile, switchProfile } from "./profiles";

test("profiles keep their own bands when switching, and the last one cannot be removed", () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  addProfile(s, "b");
  s.fixedFilters = [{ freq: 100, q: 1, gainDb: 3 }];
  switchProfile(s, "custom");
  expect(s.fixedFilters).toEqual(DEFAULT_SETTINGS.fixedFilters);
  switchProfile(s, "b");
  expect(s.fixedFilters).toEqual([{ freq: 100, q: 1, gainDb: 3 }]);
  removeProfile(s);
  expect(s.profileId).toBe("custom");
  removeProfile(s);
  expect(s.profiles.length).toBe(1);
});
