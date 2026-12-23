// The boost of each volume group over the frequencies, for the sidebar picture and its preview in the settings.
import { combinedResponseDb } from "../../shared/math";
import type { Filter } from "../../shared/types";
import { app } from "../core";
import { groupColor, SR } from "../eq/util";

/** 20 Hz to 20 kHz, evenly on a logarithmic scale. */
export const HZ = Array.from({ length: 91 }, (_, i) => 20 * 1000 ** (i / 90));
export interface Curve { color: string; db: number[] }

/** A group that is switched off has none. `filters` picks what each group adds: the boost now, or its stored full gains. */
export const curvesOf = (filters: (id: string) => Filter[]): Curve[] =>
  app.settings.groups.flatMap((g, i) => (g.enabled === false ? [] : [{ color: groupColor(i)!, db: combinedResponseDb(filters(g.id), HZ, SR) }]));
