import { expect, test } from "bun:test";
import { DEFAULT_SETTINGS } from "./defaults";
import { addGear, addProfile, removeGear, removeProfile, switchGear, switchProfile, synced } from "./profiles";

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

test("gear profiles keep their own gear and markers, add copies the active one, the last stays", () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  addGear(s, "g2");
  expect(s.gearProfileId).toBe("g2");
  expect(s.gearProfiles.map((p) => p.name)).toEqual(["My gear", "Gear 2"]);
  s.gear.kind = "speakers"; s.gear.sensitivityDb = 90; s.markers = [{ id: "a", name: "A", db: 50 }]; s.volumeWarnPercent = 30;
  s.preampDb = 3; // global, not part of a gear profile
  switchGear(s, "gear1");
  expect(s.gear).toEqual(DEFAULT_SETTINGS.gear);
  expect(s.markers).toEqual(DEFAULT_SETTINGS.markers);
  expect(s.volumeWarnPercent).toBe(60);
  expect(s.preampDb).toBe(3);
  const out = synced(s);
  expect(out.gearProfiles[1]!.gear.sensitivityDb).toBe(90);
  switchGear(s, "g2");
  expect(s.gear.kind).toBe("speakers");
  expect(s.markers).toEqual([{ id: "a", name: "A", db: 50 }]);
  removeGear(s);
  expect(s.gearProfileId).toBe("gear1");
  removeGear(s);
  expect(s.gearProfiles.length).toBe(1);
  expect(s.profiles.length).toBe(1); // EQ profiles untouched
});
