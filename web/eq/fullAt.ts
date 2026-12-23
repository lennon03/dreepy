// "Full at" of a volume group: the level at and below which its boost is full. Stored as a marker or a level (fullAtDbOf); pure.
import { flatAt, fullAtDbOf } from "../../shared/math";
import type { Gear, Marker, VolumeGroup } from "../../shared/types";

type Full = Pick<VolumeGroup, "fullAtDb" | "fullAtLevelDb" | "fullAtMarker">;
type Levels = { gear: Gear; markers: Marker[] };

/** The level that is used now. */
export const fullLevelOf = (g: Full, s: Levels): number => flatAt(s) - fullAtDbOf(g, s);
/** The marker the group is tied to; none when it is gone or no longer lies below flat. */
export const fullMarkOf = (g: Full, s: Levels): Marker | undefined => s.markers.find((m) => m.id === g.fullAtMarker && m.db < flatAt(s));

export function setFullMark(g: Full, id: string, s: Levels) {
  g.fullAtMarker = id;
  delete g.fullAtLevelDb;
  g.fullAtDb = fullAtDbOf({ fullAtDb: g.fullAtDb, fullAtMarker: id }, s); // the distance stays as the fallback
}
export function setFullLevel(g: Full, db: number) {
  delete g.fullAtMarker;
  g.fullAtLevelDb = Math.round(db * 100) / 100;
}

/** How near a drag has to come to a marker to take it, in percent. */
const REACH = 2;
/** The marker a move of the slider from `from` to `to` (both in percent) lands on. A drag takes the nearest one within reach;
 *  a key takes the first one it steps onto or over, so the next press leaves it again. */
export function snapMark(from: number, to: number, marks: { id: string; at: number }[], byKey: boolean): string | undefined {
  const way = Math.sign(to - from);
  const near = byKey
    ? marks.filter((m) => (m.at - from) * way > 1e-6 && (to - m.at) * way > -1e-6).sort((a, b) => (a.at - b.at) * way)
    : marks.filter((m) => Math.abs(m.at - to) <= REACH).sort((a, b) => Math.abs(a.at - to) - Math.abs(b.at - to));
  return near[0]?.id;
}
