// How Atmos (E-AC-3 JOC) songs play: the setting, the render that will play, and which gain counts. Pure, so it is unit-tested.
import { FALLBACK_GAIN_DB } from "../defaults";
import type { SpatialRender } from "../openjoc";
import type { HrtfId } from "../openjoc-hrtf";

export const SPATIAL_MODES: readonly SpatialRender[] = ["binaural-dreepy", "binaural-ku100", "binaural-kemar", "stereo"];
export const DEFAULT_SPATIAL_MODE: SpatialRender = "binaural-dreepy";

/** A saved spatial mode made safe: absent or unknown means the default. */
export const cleanSpatialMode = (x: unknown): SpatialRender => (SPATIAL_MODES as readonly unknown[]).includes(x) ? (x as SpatialRender) : DEFAULT_SPATIAL_MODE;

/** The head model a render needs; null for stereo. */
export const hrtfOf = (r: SpatialRender): HrtfId | null => (r === "binaural-dreepy" ? "dreepy" : r === "binaural-ku100" ? "ku100" : r === "binaural-kemar" ? "kemar" : null);

/** The render that will play: the setting, or stereo while its head model is not downloaded. */
export const playRender = (mode: SpatialRender, ready: (id: HrtfId) => boolean): SpatialRender => {
  const id = hrtfOf(mode);
  return id && !ready(id) ? "stereo" : mode;
};

/** True when the song that plays (in `playing`) has to be reloaded in `target` because the user changed the setting. */
export const needsRenderSwitch = (playing: SpatialRender | null | undefined, target: SpatialRender): boolean => !!playing && playing !== target;

/** A song's gain counts only when it was measured in the render that plays. */
export const gainCounts = (measured: SpatialRender | undefined | null, play: SpatialRender): boolean => measured === play;

interface Measured { trackGainDb: number | null; spatialRender?: SpatialRender | undefined }

/** True when a spatial song has to be measured (again) for this render. */
export const needsSpatialGain = (t: Measured, play: SpatialRender): boolean => t.trackGainDb === null || !gainCounts(t.spatialRender, play);

/** A binaural render reads about 6 dB louder than the stereo one (ARCHITECTURE.md), so a song with only a stereo gain starts this much lower in binaural. */
export const BINAURAL_GUARD_DB = -6;

/** The Dreepy head renders about 3.5 dB louder than the KU100 and KEMAR ones, so a gain measured with one of them starts this much lower. */
export const DREEPY_GUARD_DB = -3;

/**
 * The gain a spatial song plays with at once, while the real one is measured in the background (a binaural measure takes about 90 s,
 * and playing never waits for it). The measured gain of this render when there is one; else the stereo gain with a guard when
 * only a stereo gain exists and a binaural render plays; else a gain measured in another render as it is (not raised, so a wrong guess is
 * never louder); else the fixed gain of songs that could not be measured.
 */
export function spatialGain(t: Measured, play: SpatialRender): { gainDb: number; provisional: boolean } {
  if (t.trackGainDb === null) return { gainDb: FALLBACK_GAIN_DB, provisional: true };
  if (gainCounts(t.spatialRender, play)) return { gainDb: t.trackGainDb, provisional: false };
  const fromStereo = t.spatialRender === "stereo" || !t.spatialRender;
  const guard = fromStereo ? (play !== "stereo" ? BINAURAL_GUARD_DB : 0) : play === "binaural-dreepy" ? DREEPY_GUARD_DB : 0;
  return { gainDb: t.trackGainDb + guard, provisional: true };
}

/** Short names for the UI. */
export const RENDER_NAMES: Record<SpatialRender, string> = { "binaural-dreepy": "Headphones (Dreepy head)", "binaural-ku100": "Headphones (KU100 head)", "binaural-kemar": "Headphones (KEMAR head)", stereo: "Stereo" };

/** The reason a spatial song cannot play, in the app's tone. `raw` is the message of whatever failed. */
export function spatialError(title: string, raw: string): string {
  const m = raw.toLowerCase();
  if (/not running|no service worker/.test(m)) return "Atmos songs need the app to finish starting. Reload the page and try again.";
  if (/did not hand over|not available/.test(m)) return `Cannot open "${title}". Pick its folder again in Library settings.`;
  if (/no e-ac-3 track|not e-ac-3|lost sync|no samples|not an e-ac-3|openjoc|too short/.test(m)) return `Cannot play "${title}". Its Atmos stream is not supported yet, or the file is copy-protected.`;
  if (/decoder|wasm/.test(m)) return "Could not load the Atmos decoder. Check your connection and reload the page.";
  return `Cannot play "${title}"`;
}
