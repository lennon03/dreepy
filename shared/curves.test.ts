import { expect, test } from "bun:test";
import { parseCurve } from "./curves";

test("frequency response files, also with decimal commas", () => {
  for (const t of ["* Freq SPL\n20.5\t65.3", "20.5,65.3,0.1", "20.5, 65.3", "20,5 65,3", "20,5;65,3", "20,5\t65,3\t0,1", "20.5;65.3"]) expect(parseCurve(t)).toEqual([[20.5, 65.3]]);
  expect(parseCurve("20 65,3\n30,65")).toEqual([[20, 65.3], [30, 65]]);
});
