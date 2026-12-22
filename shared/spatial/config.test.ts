import { expect, test } from "bun:test";
import { DEFAULT_SETTINGS, FALLBACK_GAIN_DB } from "../defaults";
import { BINAURAL_GUARD_DB, DREEPY_GUARD_DB, cleanSpatialMode, gainCounts, needsRenderSwitch, needsSpatialGain, playRender, spatialError, spatialGain, loadPeakDb } from "./config";

test("the setting: absent or invalid is the default (Dreepy head); a saved KU100 or KEMAR stays", () => {
  expect(DEFAULT_SETTINGS.spatialMode).toBe("binaural-dreepy");
  for (const bad of [undefined, null, "", "binaural", "KU100", 3, {}, []]) expect(cleanSpatialMode(bad)).toBe("binaural-dreepy");
  for (const ok of ["binaural-dreepy", "binaural-ku100", "binaural-kemar", "stereo"]) expect(cleanSpatialMode(ok)).toBe(ok as never);
});

test("the render that plays follows the setting, and is stereo without the head model", () => {
  const none = () => false, ku = (id: string) => id === "ku100";
  expect(playRender("stereo", ku)).toBe("stereo");
  expect(playRender("binaural-ku100", ku)).toBe("binaural-ku100");
  expect(playRender("binaural-ku100", none)).toBe("stereo");
  expect(playRender("binaural-kemar", ku)).toBe("stereo");
  expect(playRender("binaural-dreepy", ku)).toBe("stereo");
  expect(playRender("binaural-dreepy", (id) => id === "dreepy")).toBe("binaural-dreepy");
});

test("a gain counts only for the render it was measured in", () => {
  expect(gainCounts("stereo", "stereo")).toBe(true);
  expect(gainCounts("stereo", "binaural-ku100")).toBe(false);
  expect(gainCounts("binaural-ku100", "binaural-kemar")).toBe(false);
  expect(gainCounts(undefined, "stereo")).toBe(false);
  expect(needsSpatialGain({ trackGainDb: null }, "stereo")).toBe(true);
  expect(needsSpatialGain({ trackGainDb: -5, spatialRender: "stereo" }, "stereo")).toBe(false);
  expect(needsSpatialGain({ trackGainDb: -5, spatialRender: "stereo" }, "binaural-ku100")).toBe(true);
});

test("the provisional gain", () => {
  expect(spatialGain({ trackGainDb: -5, spatialRender: "binaural-ku100" }, "binaural-ku100")).toEqual({ gainDb: -5, provisional: false });
  expect(spatialGain({ trackGainDb: null }, "binaural-ku100")).toEqual({ gainDb: FALLBACK_GAIN_DB, provisional: true });
  expect(spatialGain({ trackGainDb: -5, spatialRender: "stereo" }, "binaural-ku100")).toEqual({ gainDb: -5 + BINAURAL_GUARD_DB, provisional: true });
  expect(spatialGain({ trackGainDb: -5 }, "binaural-kemar")).toEqual({ gainDb: -5 + BINAURAL_GUARD_DB, provisional: true });
  expect(spatialGain({ trackGainDb: -7, spatialRender: "binaural-ku100" }, "stereo")).toEqual({ gainDb: -7, provisional: true });
  expect(spatialGain({ trackGainDb: -7, spatialRender: "binaural-ku100" }, "binaural-kemar")).toEqual({ gainDb: -7, provisional: true });
  // the Dreepy render is louder: a KU100 / KEMAR gain starts lower, a stereo one gets the binaural guard, its own gain counts
  expect(spatialGain({ trackGainDb: -7, spatialRender: "binaural-ku100" }, "binaural-dreepy")).toEqual({ gainDb: -7 + DREEPY_GUARD_DB, provisional: true });
  expect(spatialGain({ trackGainDb: -7, spatialRender: "stereo" }, "binaural-dreepy")).toEqual({ gainDb: -7 + BINAURAL_GUARD_DB, provisional: true });
  expect(spatialGain({ trackGainDb: -7, spatialRender: "binaural-dreepy" }, "binaural-dreepy")).toEqual({ gainDb: -7, provisional: false });
  expect(needsSpatialGain({ trackGainDb: -5, spatialRender: "binaural-ku100" }, "binaural-dreepy")).toBe(true);
});

test("error texts are short and plain", () => {
  expect(spatialError("A", "Atmos songs ... service worker, which is not running yet")).toContain("Reload");
  expect(spatialError("A", "no E-AC-3 track in the file")).toContain("not supported");
  expect(spatialError("A", "OpenJOC: bad stream")).toContain("copy-protected");
  expect(spatialError("A", "weird")).toBe('Cannot play "A": weird');
});

test("needsRenderSwitch: only when a render plays and differs from the target", () => {
  {
    expect(needsRenderSwitch("stereo", "binaural-dreepy")).toBe(true);
    expect(needsRenderSwitch("binaural-dreepy", "binaural-dreepy")).toBe(false);
    expect(needsRenderSwitch(null, "stereo")).toBe(false);
    expect(needsRenderSwitch(undefined, "stereo")).toBe(false);
  }
});

test("an Atmos song's peak counts only in the render it was measured in", () => {
  const t = { trackGainDb: -5, spatialRender: "binaural-ku100" as const, peakDb: -3 };
  expect(loadPeakDb(t, "binaural-ku100")).toBe(-3);
  expect(loadPeakDb(t, "stereo")).toBe(null);
  expect(loadPeakDb({ trackGainDb: null, peakDb: -3 }, "stereo")).toBe(null);
  expect(loadPeakDb({ trackGainDb: -5, peakDb: -3 }, null)).toBe(-3);
  expect(loadPeakDb({ trackGainDb: -5 }, null)).toBe(null);
});
