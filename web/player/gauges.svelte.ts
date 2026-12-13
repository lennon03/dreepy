// The scale shared by the sidebar bars and the player bar gauges: 0 dB at the bottom, the largest group gain at the top; with a cut anywhere, 0 dB is the midline.
import { app } from "../core";

/** the group's full gain: the stored gain of its largest filter */
export const fullOf = (fs: { gainDb: number; enabled?: boolean }[]) => fs.reduce((m, f) => (f.enabled !== false && Math.abs(f.gainDb) > Math.abs(m) ? f.gainDb : m), 0);

export const scale = () => {
  const groups = app.settings.groups;
  return { top: Math.max(1, ...groups.map((g) => Math.abs(fullOf(g.filters)))), mid: groups.some((g) => fullOf(g.filters) < 0) };
};

/** the gain the group applies right now; 0 when the group or the EQ is off */
export const liveDb = (g: { id: string; enabled?: boolean }) =>
  app.settings.eqEnabled && app.settings.volumeEqEnabled && g.enabled !== false ? (app.live.groups.find((r) => r.id === g.id)?.boostDb ?? 0) : 0;

/** fill position in % of the bar for a gain */
export function fill(db: number, s: { top: number; mid: boolean }) {
  const f = Math.max(-1, Math.min(1, db / s.top));
  const [from, to] = s.mid ? [Math.min(0, f) / 2 + 0.5, Math.max(0, f) / 2 + 0.5] : [0, Math.max(0, f)];
  return { bottom: from * 100, height: (to - from) * 100 };
}
