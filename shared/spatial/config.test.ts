import { expect, test } from "bun:test";
import { DEFAULT_SETTINGS, FALLBACK_GAIN_DB } from "../defaults";
import { BINAURAL_GUARD_DB, cleanSpatialMode, gainCounts, needsSpatialGain, playRender, spatialError, spatialGain } from "./config";

test("the setting: absent or invalid is the default (binaural KU100)", () => {
  expect(DEFAULT_SETTINGS.spatialMode).toBe("binaural-ku100");
  for (const bad of [undefined, null, "", "binaural", "KU100", 3, {}, []]) expect(cleanSpatialMode(bad)).toBe("binaural-ku100");
  for (const ok of ["binaural-ku100", "binaural-kemar", "stereo"]) expect(cleanSpatialMode(ok)).toBe(ok as never);
});

test("the render that plays follows the setting, and is stereo without the head model", () => {
  const none = () => false, ku = (id: string) => id === "ku100";
  expect(playRender("stereo", ku)).toBe("stereo");
  expect(playRender("binaural-ku100", ku)).toBe("binaural-ku100");
  expect(playRender("binaural-ku100", none)).toBe("stereo");
  expect(playRender("binaural-kemar", ku)).toBe("stereo");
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
});

test("error texts are short and plain", () => {
  expect(spatialError("A", "Atmos songs ... service worker, which is not running yet")).toContain("Reload");
  expect(spatialError("A", "no E-AC-3 track in the file")).toContain("not supported");
  expect(spatialError("A", "OpenJOC: bad stream")).toContain("copy-protected");
  expect(spatialError("A", "weird")).toBe('Cannot play "A"');
});
