import { persist } from "../core/persist.svelte";
import type { CurveKind } from "../../shared/types";

// What the preview shows and what its level slider is set to, shared with the volume change preview. earId: the Set by ear result drawn as dots (null or "" = none).
// fitKind: the curve type the Set by ear results are fitted to (cards and Calculate); showFit: the volume change preview draws that fit, dashed.
export const preview = $state<{ view: "response" | "volume"; follow: boolean; slider: number | null; /** The playing level the slider was last seen at. */ at: number | null; earId: string | null; fitKind: CurveKind; showFit: boolean }>({ view: "volume", follow: false, slider: null, at: null, earId: null, fitKind: "power", showFit: true });

persist("dreepy.preview", () => ({ view: preview.view, follow: preview.follow, earId: preview.earId, fitKind: preview.fitKind, showFit: preview.showFit }),
  (v) => Object.assign(preview, v, { slider: null, at: null }));
