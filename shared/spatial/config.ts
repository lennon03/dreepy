// How Atmos (E-AC-3 JOC) songs play: the setting, the render that will play, and which gain counts. Pure, so it is unit-tested.
import { FALLBACK_GAIN_DB } from "../defaults";
import type { SpatialRender } from "../openjoc";
import { ownHead, type HrtfId } from "../openjoc-hrtf";

/** The choices that are always there; the user's own SOFA files come on top. */
export const SPATIAL_MODES: readonly SpatialRender[] = ["binaural-dreepy", "binaural-ku100", "binaural-kemar", "stereo"];
export const DEFAULT_SPATIAL_MODE: SpatialRender = "binaural-dreepy";

const WIDE = "+916";
/** Its virtual speakers are 9.1.6, not 7.1.4. */
export const isWide = (r: SpatialRender): boolean => r.endsWith(WIDE);
/** The same head on the other virtual speakers; stereo has none. */
export const withWide = (r: SpatialRender, wide: boolean): SpatialRender => {
  const base = (isWide(r) ? r.slice(0, -WIDE.length) : r) as SpatialRender;
  return wide && base !== "stereo" ? (`${base}${WIDE}` as SpatialRender) : base;
};
export const isRender = (x: unknown): x is SpatialRender => {
  if (typeof x !== "string") return false;
  const base = withWide(x as SpatialRender, false);
  return (SPATIAL_MODES as readonly string[]).includes(base) ? x === base || base !== "stereo" : base.startsWith("binaural-") && ownHead(base.slice(9));
};
/** A saved spatial mode made safe: absent or unknown means the default. */
export const cleanSpatialMode = (x: unknown): SpatialRender => (isRender(x) ? x : DEFAULT_SPATIAL_MODE);

/** The head model a render needs; null for stereo. */
export const hrtfOf = (r: SpatialRender): HrtfId | null => (r === "stereo" ? null : (withWide(r, false).slice(9) as HrtfId));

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

/** The Dreepy head renders about 3.5 dB louder than the KU100 and KEMAR ones, so a gain measured with one of them starts this much lower. The user's own file is taken to be as loud. */
export const DREEPY_GUARD_DB = -3;

/**
 * The gain a spatial song plays with at once, while the real one is measured in the background (a binaural measure takes about a minute,
 * and playing never waits for it). The measured gain of this render when there is one; else the stereo gain with a guard when
 * only a stereo gain exists and a binaural render plays; else a gain measured in another render as it is (not raised, so a wrong guess is
 * never louder); else the fixed gain of songs that could not be measured.
 */
export function spatialGain(t: Measured, play: SpatialRender): { gainDb: number; provisional: boolean } {
  if (t.trackGainDb === null) return { gainDb: FALLBACK_GAIN_DB, provisional: true };
  if (gainCounts(t.spatialRender, play)) return { gainDb: t.trackGainDb, provisional: false };
  const from = t.spatialRender ? hrtfOf(t.spatialRender) : null, to = hrtfOf(play);
  const fromStereo = t.spatialRender === "stereo" || !t.spatialRender;
  const guard = fromStereo ? (play !== "stereo" ? BINAURAL_GUARD_DB : 0) : from !== to && (to === "dreepy" || (to && ownHead(to))) ? DREEPY_GUARD_DB : 0;
  return { gainDb: t.trackGainDb + guard, provisional: true };
}

/** The peak known for a song loaded in `render` (null: an ordinary song): an Atmos song's peak is only that of the render it was measured in. */
export function loadPeakDb(t: Measured & { peakDb?: number | null }, render: SpatialRender | null): number | null {
  if (render && (t.trackGainDb === null || !gainCounts(t.spatialRender, render))) return null;
  return t.peakDb ?? null;
}

/** Short names for the UI. */
const NAMES: Record<string, string> = { dreepy: "Dreepy head", ku100: "KU100 head", kemar: "KEMAR head" };
export const renderName = (r: SpatialRender): string => {
  const id = hrtfOf(r);
  return id ? `Headphones (${NAMES[id] ?? "your head"}${isWide(r) ? ", 9.1.6" : ""})` : "Stereo";
};

/** The reason a spatial song cannot play, in the app's tone. `raw` is the message of whatever failed. */
export function spatialError(title: string, raw: string): string {
  const m = raw.toLowerCase();
  if (/not running|no service worker/.test(m)) return "Atmos songs need the app to finish starting. Reload the page and try again.";
  if (/did not hand over|not available/.test(m)) return `Cannot open "${title}". Pick its folder again in Library settings.`;
  if (/no e-ac-3 track|not e-ac-3|lost sync|no samples|not an e-ac-3|openjoc|too short/.test(m)) return `Cannot play "${title}". Its Atmos stream is not supported yet, or the file is copy-protected.`;
  if (/decoder|wasm/.test(m)) return "Could not load the Atmos decoder. Check your connection and reload the page.";
  if (/could not be read|notreadable|i\/o read/.test(m)) return `Cannot read "${title}". The file changed or its folder is not available: rescan the library.`;
  return `Cannot play "${title}": ${raw || "unknown reason"}`;
}

/** Why a SOFA file cannot be a head, in the app's tone. `raw` is the decoder's message. */
export function sofaError(raw: string): string {
  const m = raw.toLowerCase();
  if (/compress|filter|pipeline/.test(m)) return "This SOFA file is compressed. Save it without compression and try again.";
  if (/resource limit|out of memory|too large/.test(m)) return "This SOFA file is too large.";
  if (/convention/.test(m)) return "This SOFA file is not a head measurement (SimpleFreeFieldHRIR).";
  if (/container/.test(m)) return "This is not a SOFA file, or it is damaged.";
  if (/coverage|interpolation/.test(m)) return "This SOFA file has too few directions around the head.";
  if (/could not load|^decoder/.test(m)) return "Could not load the Atmos decoder. Check your connection and try again.";
  return `This SOFA file cannot be used (${raw.replace(/^.*?create the decoder: /, "")}).`;
}
