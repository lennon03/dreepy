// The Spatial audio setting's state for the UI: the render that plays now, and the head model download with its progress and error.
import type { SpatialRender } from "../../shared/openjoc";
import { cleanSpatialMode, DEFAULT_SPATIAL_MODE, hrtfOf } from "../../shared/spatial/config";
import type { Settings } from "../../shared/types";
import { downloadHrtf, hrtfReady, targetRender } from "./web/spatial-mode";

export const spatialUi = $state<{ busy: boolean; pct: number; error: string; render: SpatialRender }>({ busy: false, pct: 0, error: "", render: targetRender() });

/** Sets how Atmos songs play. A binaural choice downloads its head model first when it is not there: until it is, stereo plays. */
export async function chooseSpatial(settings: Settings, mode: SpatialRender): Promise<void> {
  settings.spatialMode = mode;
  spatialUi.error = "";
  await fetchHead(settings, mode);
}

async function fetchHead(settings: Settings, mode: SpatialRender): Promise<void> {
  const id = hrtfOf(mode);
  if (!id || hrtfReady(id) || spatialUi.busy) return;
  spatialUi.busy = true;
  spatialUi.pct = 0;
  const ok = await downloadHrtf(id, (f) => { spatialUi.pct = Math.round(f * 100); });
  spatialUi.busy = false;
  if (!ok && settings.spatialMode === mode) spatialUi.error = "Could not download the head model. Check your connection and try again. Atmos songs play in stereo until then.";
}

let triedDefault = false;
/** The default head model (small) is fetched by itself, once per launch, when the library has Atmos songs: no visit to the settings needed. */
export async function ensureDefaultHead(settings: Settings, hasSpatial: boolean): Promise<void> {
  if (triedDefault || !hasSpatial || cleanSpatialMode(settings.spatialMode) !== DEFAULT_SPATIAL_MODE) return;
  triedDefault = true;
  await fetchHead(settings, DEFAULT_SPATIAL_MODE);
}
