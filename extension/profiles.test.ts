// What the app saves and pushes stays valid for the extension, installed older versions included: it reads the same keys.
import { expect, test } from "bun:test";
import before from "../shared/fixtures/profiles-before.json";
import { computeLevel } from "../shared/math";
import { forkBuiltin, stored } from "../shared/profiles";
import { cleanSettings as load } from "../shared/settings";
import type { Settings } from "../shared/types";
import { cleanSettings } from "./settings";

const level = (s: Settings) => computeLevel({ settings: { ...s, playerVolumeDb: 0 }, windowsVolumeDb: -10, track: { trackGainDb: -6, loudnessLufs: -12 }, sampleRate: 48000 }).finalLevelDb;

test("the saved form is read with the same sound and the profile's name", () => {
  for (const [shape, { raw }] of Object.entries(before as unknown as Record<string, { raw: unknown }>)) {
    const s = load(raw);
    forkBuiltin(s, "forked");
    for (const pushed of [s, stored(s)]) {
      const got = cleanSettings(JSON.parse(JSON.stringify(pushed)))!;
      expect([shape, level(got)]).toEqual([shape, level(s)]);
      expect(got.profiles.find((p) => p.id === got.profileId)?.name).toBe(s.profiles.find((p) => p.id === s.profileId)!.name);
    }
  }
});
