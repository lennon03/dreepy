// Which objects carry a kind of sound (KINDS in kinds.ts). `kinds`: one per object, -1 while nothing was judged. Pure.
import { MIX } from "../../../shared/spatial/kinds";

/** The objects (a bit each) of this kind. One that is not judged stays in or out as it is in `before`. */
export function kindMask(kinds: ArrayLike<number>, kind: number, before = 0): number {
  let mask = 0;
  for (let i = 0; i < kinds.length; i++) if (kinds[i] === kind || (kinds[i]! < 0 && before & (1 << i))) mask |= 1 << i;
  return mask;
}
/** The kinds that some of these objects (a bit each) carry, low to high; a mix is none. */
export function kindsOf(kinds: ArrayLike<number>, objects: number): number[] {
  const found: number[] = [];
  for (let k = 0; k < MIX; k++) if (kindMask(kinds, k) & objects) found.push(k);
  return found;
}
