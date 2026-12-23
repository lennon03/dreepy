import { afterAll, expect, test } from "bun:test";
import { DEFAULT_SETTINGS, defaultVolumeLimit } from "../../shared/defaults";
import { addProfile } from "../../shared/profiles";
import { cleanSettings } from "../../shared/settings";
import { noVolumeLimit } from "./limit";

afterAll(() => defaultVolumeLimit(60)); // the other tests are the website's

const storage = (init: Record<string, string> = {}) => ({ all: init, getItem: (k: string) => init[k] ?? null, setItem: (k: string, v: string) => void (init[k] = v) });
const limits = (s: ReturnType<typeof cleanSettings>) => [s.volumeWarnPercent, ...s.profiles.map((p) => p.volumeWarnPercent)];

test("the app starts without a limit: first run, missing values, a new profile", () => {
  expect(DEFAULT_SETTINGS.volumeWarnPercent).toBe(60); // the website
  noVolumeLimit(storage());
  expect(limits(cleanSettings(null))).toEqual([100, 100]);
  expect(limits(cleanSettings({ version: 1, gearProfiles: [{ id: "a", name: "A" }] }))).toEqual([100, 100, 100]);
  const s = cleanSettings(null);
  addProfile(s, "b");
  expect(limits(s)).toEqual([100, 100, 100]);
});
test("a saved 60 is raised once, another value and a later 60 stay", () => {
  const saved = (p: number, q: number) => JSON.stringify({ version: 1, volumeWarnPercent: p, gearProfiles: [{ id: "a", volumeWarnPercent: p }, { id: "b", volumeWarnPercent: q }] });
  const st = storage({ "dreepy:settings": saved(60, 45) });
  noVolumeLimit(st);
  expect(st.all["dreepy:settings"]).toBe(saved(100, 45));
  st.setItem("dreepy:settings", saved(60, 45));
  noVolumeLimit(st);
  expect(st.all["dreepy:settings"]).toBe(saved(60, 45));
});
test("the profiles of the newer format are raised as well", () => {
  const st = storage({ "dreepy:settings": JSON.stringify({ version: 1, volumeWarnPercent: 60, profiles: [{ id: "a", volumeWarnPercent: 60 }] }) });
  noVolumeLimit(st);
  expect(JSON.parse(st.all["dreepy:settings"]!).profiles[0].volumeWarnPercent).toBe(100);
});
