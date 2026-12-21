// Shared bits of the gain modes UI (GainCard, the player bar's gain button).
import { LOUD_DB } from "../../shared/gain";
import { api, app } from "../core";

export const gainState = $state({ measuring: false });

/** The system volume the math uses: the live one where it can be read, else 0 dB. */
export const systemDb = () => (app.windowsVolume.available ? app.windowsVolume.db : 0);

/** "Make it loud" was done: the gear is set up by ear with LOUD_DB as the loudest. */
export const loudIsSet = () => app.settings.gear.unknown && app.settings.gear.referenceDb !== null && app.settings.gear.comfortDb === LOUD_DB;

// ----- system volume read (through the helper): the gain is the system volume, as a share of the system volume warning (100% = exactly at the warning) -----
const warnScalar = () => Math.max(0.01, app.settings.volumeWarnPercent / 100);
/** The gain in %: the system volume over the warning volume. null where the system volume cannot be read. */
export const gainPct = (): number | null => (app.windowsVolume.available ? (app.windowsVolume.scalar / warnScalar()) * 100 : null);
/** The highest gain in %: the system volume at 100%. */
export const gainPctMax = () => Math.round(100 / warnScalar());
let pctTimer: ReturnType<typeof setTimeout> | null = null, pctPending: number | null = null;
/** Moves the system volume so the gain is `pct` % of the warning volume (about every 50 ms while dragging). */
export function setGainPct(pct: number) {
  const w = app.windowsVolume;
  if (!w.available) return;
  const sc = Math.min(1, Math.max(0, (pct / 100) * warnScalar()));
  app.windowsVolume = { ...w, scalar: sc }; // at once; the server's reading confirms it
  pctPending = sc;
  if (pctTimer) return;
  pctTimer = setTimeout(() => { pctTimer = null; const v = pctPending; pctPending = null; if (v !== null) api.setSystemVolumeScalar(v).catch(() => {}); }, 50);
}
