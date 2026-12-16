import { persist } from "../core/persist.svelte";
import type { CurveKind } from "../../shared/types";

// What the preview shows and what its level slider is set to, shared with the volume change preview. earId: the Set by ear result drawn as dots (null = the newest, "" = none).
// fitKind: the curve type the Set by ear results are fitted to (cards and Calculate); showFit: the volume change preview draws that fit, dashed.
export const preview = $state<{ view: "response" | "volume"; follow: boolean; slider: number | null; earId: string | null; fitKind: CurveKind; showFit: boolean }>({ view: "response", follow: false, slider: null, earId: null, fitKind: "power", showFit: true });

persist("dreepy.preview", () => ({ view: preview.view, follow: preview.follow, slider: preview.slider, earId: preview.earId, fitKind: preview.fitKind, showFit: preview.showFit }),
  (v) => Object.assign(preview, v));
