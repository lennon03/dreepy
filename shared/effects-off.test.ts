// Settings saved with "All effects" off, a switch that is gone: they load as silent of effects as they were.
import { describe, expect, test } from "bun:test";
import { DEFAULT_SETTINGS } from "./defaults";
import { activeLab, DEFAULT_LOUDNESS_LAB } from "./loudness/config";
import { computeLevel, unreadSystemDb } from "./math";
import { addProfile, stored, switchProfile } from "./profiles";
import { cleanSettings, readExport } from "./settings";
import type { Settings } from "./types";

/** Two profiles with everything on, the lab too, and all effects off. */
function off(): Settings {
  const s = structuredClone(DEFAULT_SETTINGS);
  addProfile(s, "a");
  s.fixedEnabled = s.volumeEqEnabled = true;
  s.fixedFilters = [{ freq: 1000, q: 1, gainDb: 6 }];
  s.loudnessLab = { ...DEFAULT_LOUDNESS_LAB, mode: "hybrid" };
  s.preampDb = -7;
  s.eqEnabled = false;
  return s;
}
const saved = () => JSON.parse(JSON.stringify(stored(off())));
const heard = (s: Settings) => [-3, -30].map((playerVolumeDb) => {
  const r = computeLevel({ settings: { ...s, playerVolumeDb }, windowsVolumeDb: unreadSystemDb(s), track: { trackGainDb: -4 }, sampleRate: 48000 });
  return [r.finalLevelDb, r.replayGainDb, r.clipCutDb, r.fixed.map((f) => f.gainDb).filter(Boolean), r.groups.flatMap((g) => g.filters.map((f) => f.gainDb)).filter(Boolean)];
});

describe("all effects off, after the switch went", () => {
  test("nothing is heard that was not, and nothing is louder", () => {
    const s = cleanSettings(saved());
    expect(heard(s)).toEqual(heard(off()));
    expect([s.eqEnabled, s.fixedEnabled, s.volumeEqEnabled, s.preampDb, s.loudnessLab?.mode, activeLab(s), s.roomOff]).toEqual([true, false, false, -7, "off", undefined, true]);
  });

  test("in every profile, also after switching", () => {
    const s = cleanSettings(saved());
    expect(s.profiles.map((p) => [p.fixedEnabled, p.volumeEqEnabled])).toEqual(s.profiles.map(() => [false, false]));
    for (const p of [...s.profiles]) {
      switchProfile(s, p.id);
      expect(heard(s).flatMap((h) => [h[3], h[4]]).flat()).toEqual([]);
    }
  });

  test("an imported file goes the same way", () => {
    const x = readExport(JSON.stringify({ app: "Dreepy", exportVersion: 1, settings: saved(), curves: [] }))!;
    expect([x.settings.eqEnabled, x.settings.fixedEnabled, x.settings.volumeEqEnabled, x.settings.roomOff]).toEqual([true, false, false, true]);
  });

  test("once: loaded again it stays, and a switch turned on since stays on", () => {
    const s = cleanSettings(saved());
    s.fixedEnabled = true;
    delete s.roomOff;
    const again = cleanSettings(JSON.parse(JSON.stringify(stored(s))));
    expect([again.eqEnabled, again.fixedEnabled, again.roomOff]).toEqual([true, true, undefined]);
  });

  test("settings with effects on are not touched", () => {
    const raw = { ...saved(), eqEnabled: true }, s = cleanSettings(raw);
    expect([s.fixedEnabled, s.volumeEqEnabled, s.loudnessLab?.mode, s.roomOff]).toEqual([true, true, "hybrid", undefined]);
  });
});
