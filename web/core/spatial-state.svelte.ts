// The Spatial audio setting's state for the UI: the render that plays now, and the head model download with its progress and error.
import type { SpatialRender } from "../../shared/openjoc";
import { cleanSpatialMode, DEFAULT_SPATIAL_MODE, hrtfOf } from "../../shared/spatial/config";
import type { Settings } from "../../shared/types";
import { downloadHrtf, hrtfReady, setSpatialMode, targetRender } from "./web/spatial-mode";

export const spatialUi = $state<{ busy: boolean; pct: number; error: string; render: SpatialRender }>({ busy: false, pct: 0, error: "", render: targetRender() });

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

const downloads = new Map<string, Promise<boolean>>();
async function fetchHead(settings: Settings, mode: SpatialRender): Promise<boolean> {
  const id = hrtfOf(mode);
  if (!id) return false;
  if (hrtfReady(id)) return true;
  const running = downloads.get(id);
  if (running) return running; // (the default one the app started by itself, or a second tap)
  if (spatialUi.busy) return false;
  const job = (async () => {
    spatialUi.busy = true;
    spatialUi.pct = 0;
    const ok = await downloadHrtf(id, (f) => { spatialUi.pct = Math.round(f * 100); });
    spatialUi.busy = false;
    if (!ok && settings.spatialMode === mode) spatialUi.error = "Could not download the head model. Check your connection and try again. Atmos songs play in stereo until then.";
    return ok;
  })();
  downloads.set(id, job);
  try { return await job; } finally { downloads.delete(id); }
}

let triedDefault = false;
/** The default head model (small) is fetched by itself, once per launch, when the library has Atmos songs: no visit to the settings needed. */
export async function ensureDefaultHead(settings: Settings, hasSpatial: boolean): Promise<void> {
  if (triedDefault || !hasSpatial || cleanSpatialMode(settings.spatialMode) !== DEFAULT_SPATIAL_MODE) return;
  triedDefault = true;
  await fetchHead(settings, DEFAULT_SPATIAL_MODE);
}
