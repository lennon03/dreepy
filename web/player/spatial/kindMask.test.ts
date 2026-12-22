import { expect, test } from "bun:test";
import { BASS, MIX, SHIMMER, VOCALS } from "../../../shared/spatial/kinds";
import { kindMask, kindsOf } from "./kindMask";

test("the objects of a kind", () => {
  const kinds = [VOCALS, BASS, VOCALS, MIX];
  expect(kindMask(kinds, VOCALS)).toBe(0b0101);
  expect(kindMask(kinds, SHIMMER)).toBe(0);
  expect(kindMask([BASS, VOCALS, VOCALS, MIX], VOCALS, 0b0101)).toBe(0b0110); // one left, one joined
});

test("an object that is not judged stays where it was", () => {
  expect(kindMask([-1, -1, VOCALS], VOCALS, 0b001)).toBe(0b101);
});

test("the kinds there are to choose from: only of the heard objects, and no mix", () => {
  expect(kindsOf([VOCALS, BASS, SHIMMER, MIX, -1], 0b11011)).toEqual([BASS, VOCALS]);
  expect(kindsOf([MIX, MIX], 0b11)).toEqual([]);
});
