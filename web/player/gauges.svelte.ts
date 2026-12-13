// Shared by the sidebar bars and the player bar gauges. Each bar has its own scale: 0 dB at the bottom, the group's full gain at the top;
// with a cut anywhere, 0 dB is the midline.
import type { VolumeGroup } from "../../shared/types";
import { app } from "../core";
import { sgn } from "../eq/util";

/** the group's full gain: the stored gain of its largest filter */
const fullOf = (g: VolumeGroup) => g.filters.reduce((m, f) => (f.enabled !== false && Math.abs(f.gainDb) > Math.abs(m) ? f.gainDb : m), 0);
export const hasCut = () => app.settings.groups.some((g) => fullOf(g) < 0);

/** What a group's bar shows. Switched off (the group or the equalizer), it is the gain it would apply, drawn dimmed. */
export function gauge(g: VolumeGroup, mid: boolean) {
  const r = app.live.groups.find((x) => x.id === g.id), full = fullOf(g);
  const eq = app.settings.eqEnabled && app.settings.volumeEqEnabled, on = eq && g.enabled !== false;
  const db = on ? (r?.boostDb ?? 0) : full * (r?.shaped ?? 0);
  const f = full ? Math.max(-1, Math.min(1, db / Math.abs(full))) : 0; // -1..1 of the scale
  const [from, to] = mid ? [Math.min(0, f) / 2 + 0.5, Math.max(0, f) / 2 + 0.5] : [0, Math.max(0, f)];
  return {
    on, bottom: from * 100, height: (to - from) * 100,
    text: on ? `${g.name}: now ${sgn(db)} dB of ${sgn(full)} dB` : `${g.name}: ${eq ? "off" : "equalizer off"}, would be ${sgn(db)} dB`,
  };
}
