// The Spatial audio setting's state for the UI: the render that plays now, and the head model download with its progress and error.
import type { SpatialRender } from "../../shared/openjoc";
import { cleanSpatialMode, DEFAULT_SPATIAL_MODE, hrtfOf, isWide, withWide } from "../../shared/spatial/config";
import { ownHead, type HrtfId } from "../../shared/openjoc-hrtf";
import type { Settings } from "../../shared/types";
import { checkHrtf, downloadHrtf, hrtfReady, importHead, onSpatialChange, ownHeads, removeHead, setSpatialMode, targetRender, type OwnHead } from "./web/spatial-mode";

export const spatialUi = $state<{ busy: boolean; pct: number; error: string; render: SpatialRender; own: readonly OwnHead[]; checking: boolean }>({ busy: false, pct: 0, error: "", render: targetRender(), own: [], checking: false });
onSpatialChange(() => { spatialUi.own = ownHeads(); });

let onPick: () => void = () => {};
/** The store's way to reload the song that plays in the render that now plays. Called only when the user picked a render (never by a background download). */
export function onSpatialPick(f: () => void): void { onPick = f; }

/** Sets how Atmos songs play. A binaural choice downloads its head model first when it is not there: until it is, stereo plays. */
export async function chooseSpatial(settings: Settings, mode: SpatialRender): Promise<void> {
  settings.spatialMode = mode;
  setSpatialMode(mode); // (the store's effect does it a tick later; the switch below needs it now)
  spatialUi.error = "";
  onPick(); // the song that plays follows at once (stereo, or a head model that is there)
  const ok = await fetchHead(settings, mode);
  if (ok && settings.spatialMode === mode) onPick(); // the pick's head model arrived: switch then (a background download alone never does)
}

// Every head model downloads on its own: picking another head while one is on its way starts that one too (it is never dropped).
const downloads = new Map<HrtfId, { job: Promise<boolean>; pct: number }>();
/** The progress shown is that of the head that is picked now, not of one that was picked before it. */
function showProgress(settings: Settings): void {
  const id = hrtfOf(cleanSpatialMode(settings.spatialMode)), d = id ? downloads.get(id) : undefined;
  spatialUi.busy = !!d;
  spatialUi.pct = d?.pct ?? 0;
}
async function fetchHead(settings: Settings, mode: SpatialRender): Promise<boolean> {
  const id = hrtfOf(mode);
  if (!id || hrtfReady(id)) { showProgress(settings); return !!id; }
  let d = downloads.get(id); // (the default one the app started by itself, or a second tap)
  if (!d) {
    const mine = { pct: 0, job: Promise.resolve(false) };
    mine.job = downloadHrtf(id, (f) => { mine.pct = Math.round(f * 100); showProgress(settings); });
    downloads.set(id, d = mine);
  }
  showProgress(settings);
  const ok = await d.job;
  downloads.delete(id);
  showProgress(settings);
  if (!ok && settings.spatialMode === mode) spatialUi.error = "Could not download the head model. Check your connection and try again. Atmos songs play in stereo until then.";
  return ok;
}

let triedDefault = false;
/** The default head model (small) is fetched by itself, once per launch, when the library has Atmos songs: no visit to the settings needed. */
export async function ensureDefaultHead(settings: Settings, hasSpatial: boolean): Promise<void> {
  if (triedDefault || !hasSpatial || cleanSpatialMode(settings.spatialMode) !== DEFAULT_SPATIAL_MODE) return;
  triedDefault = true;
  await fetchHead(settings, DEFAULT_SPATIAL_MODE);
}

/** The user's own SOFA file becomes a head and plays at once. */
export async function addHead(settings: Settings, file: File): Promise<void> {
  spatialUi.error = "";
  spatialUi.checking = true;
  try {
    const h = await importHead(file);
    await chooseSpatial(settings, withWide(`binaural-${h.id}`, isWide(cleanSpatialMode(settings.spatialMode))));
  } catch (e) { spatialUi.error = (e as Error).message; }
  finally { spatialUi.checking = false; }
}
export async function dropHead(settings: Settings, id: OwnHead["id"]): Promise<void> {
  if (hrtfOf(cleanSpatialMode(settings.spatialMode)) === id) await chooseSpatial(settings, withWide(DEFAULT_SPATIAL_MODE, isWide(settings.spatialMode!)));
  await removeHead(id);
}
/** Reads the heads on this device. A picked one that is gone (the browser cleared it) gives way to the default. */
export async function loadHeads(settings: Settings): Promise<void> {
  await checkHrtf();
  spatialUi.own = ownHeads();
  const id = hrtfOf(cleanSpatialMode(settings.spatialMode));
  if (id && ownHead(id) && !hrtfReady(id)) settings.spatialMode = withWide(DEFAULT_SPATIAL_MODE, isWide(settings.spatialMode!));
}
