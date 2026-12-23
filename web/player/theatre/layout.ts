// Theatre mode's layout, from Hummingbird's src/ui/theater.rs (compute_layout, lines 47 to 224; numbers as there). Pure.
export const HEADER_HEIGHT = 30, WINDOW_INSET = 6, COLUMN_SPACING = 32;
export const ART_GAP = 28, TRACK_INFO_HEIGHT = 60, PROGRESS_HEIGHT = 34, TRANSPORT_HEIGHT = 64, VOLUME_HEIGHT = 34, CONTROL_GAP = 10;
/** Track info, seek bar, transport and volume, as stacked under large art. */
const CONTROLS_HEIGHT = TRACK_INFO_HEIGHT + CONTROL_GAP + PROGRESS_HEIGHT + CONTROL_GAP + TRANSPORT_HEIGHT + CONTROL_GAP + VOLUME_HEIGHT;
export const THUMBNAIL_SIZE = 56;
/** Thumbnail row, seek bar and transport (no volume). */
const COMPACT_HEIGHT = THUMBNAIL_SIZE + CONTROL_GAP + PROGRESS_HEIGHT + CONTROL_GAP + TRANSPORT_HEIGHT;
const VOLUME_ROW_HEIGHT = CONTROL_GAP + VOLUME_HEIGHT;
export const MIN_ART = 160, MAX_ART = 560;
/** The controls under the art are never narrower than this (space permitting). */
export const MIN_COLUMN_WIDTH = 300;

export type ColumnMode = "single" | "double" | "triple";
export type Panel = "lyrics" | "queue";
export type Playback = { kind: "large"; art: number } | { kind: "compact"; volume: boolean };
export type Panels = { kind: "stacked"; width: number } | { kind: "side"; queueWidth: number };
export type Body =
  | { kind: "playback"; playback: Playback }
  /** One column: a thumbnail row, one panel, then the controls. */
  | { kind: "panel"; panel: Panel }
  | { kind: "columns"; playback: Playback; playbackWidth: number; panels: Panels };
export interface Layout { mode: ColumnMode; body: Body; padding: number }

export function columnMode(width: number, height: number): ColumnMode {
  const ratio = width / Math.max(height, 1);
  if (ratio < 3 / 4 || width < 760) return "single";
  return ratio <= 3 / 2 || width < 1100 ? "double" : "triple";
}

/** What the one-column layout shows; lyrics win if both are switched on. */
export const singleView = (queue: boolean, lyrics: boolean): Panel | null => (lyrics ? "lyrics" : queue ? "queue" : null);

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** `width` and `height` are the window's, less the inset on both sides. */
export function computeLayout(width: number, height: number, queue: boolean, lyrics: boolean): Layout {
  const padding = width < 520 || height < 420 ? 20 : 28;
  const bodyWidth = width - padding * 2;
  const bodyHeight = height - HEADER_HEIGHT - padding * 1.5;
  const playbackFor = (available: number): Playback => {
    const art = Math.min(available, bodyHeight - CONTROLS_HEIGHT - ART_GAP, MAX_ART);
    return art >= MIN_ART ? { kind: "large", art } : { kind: "compact", volume: bodyHeight >= COMPACT_HEIGHT + VOLUME_ROW_HEIGHT };
  };
  const alone = (): Body => ({ kind: "playback", playback: playbackFor(bodyWidth) });
  const columns = (playbackWidth: number, panels: Panels): Body => ({ kind: "columns", playback: playbackFor(playbackWidth), playbackWidth, panels });

  const mode = columnMode(width, height);
  let body: Body;
  if (mode === "single") {
    const panel = singleView(queue, lyrics);
    // no panel selected, or too short to fit one
    body = panel && bodyHeight >= COMPACT_HEIGHT + VOLUME_ROW_HEIGHT + 140 ? { kind: "panel", panel } : alone();
  } else if (!queue && !lyrics) body = alone();
  else if (mode === "triple" && queue && lyrics) {
    body = columns(clamp(bodyWidth * 0.32, MIN_COLUMN_WIDTH, MAX_ART), { kind: "side", queueWidth: clamp(bodyWidth * 0.26, 280, 480) });
  } else {
    // two columns, or three with only one panel switched on
    const panelWidth = clamp(width * 0.42, 300, 560);
    body = columns(bodyWidth - panelWidth - COLUMN_SPACING, { kind: "stacked", width: panelWidth });
  }
  return { mode, body, padding };
}
