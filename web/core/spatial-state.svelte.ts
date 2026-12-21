// The Spatial audio setting's state for the UI: the render that plays now, and the head model download with its progress and error.
import type { SpatialRender } from "../../shared/openjoc";
import { hrtfOf } from "../../shared/spatial/config";
import type { Settings } from "../../shared/types";
import { downloadHrtf, hrtfReady, targetRender } from "./web/spatial-mode";

export const spatialUi = $state<{ busy: boolean; pct: number; error: string; render: SpatialRender }>({ busy: false, pct: 0, error: "", render: targetRender() });

/** Sets how Atmos songs play. A binaural choice downloads its head model first when it is not there: until it is, stereo plays. */
export async function chooseSpatial(settings: Settings, mode: SpatialRender): Promise<void> {
  settings.spatialMode = mode;
  const id = hrtfOf(mode);
  spatialUi.error = "";
  if (!id || hrtfReady(id) || spatialUi.busy) return;
  spatialUi.busy = true;
  spatialUi.pct = 0;
  const ok = await downloadHrtf(id, (f) => { spatialUi.pct = Math.round(f * 100); });
  spatialUi.busy = false;
  if (!ok && settings.spatialMode === mode) spatialUi.error = "Could not download the head model. Check your connection and try again. Atmos songs play in stereo until then.";
}
