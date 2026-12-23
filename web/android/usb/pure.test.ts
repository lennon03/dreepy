import { expect, test } from "bun:test";
import { bitPerfect, exact } from "./pure";

const s = { open: true, sdk: 34, rate: 44100, bits: 24, sourceBits: 16, bitPerfect: true };
test("Pure says bit-perfect only for 16 and 24-bit files the route confirms", () => {
  expect(bitPerfect(s, 44100)).toBe(true);
  expect(bitPerfect({ ...s, sourceBits: 24 }, 44100)).toBe(true);
  expect(bitPerfect({ ...s, route: "usb", confirmed: true, bitPerfect: undefined }, 44100)).toBe(true);
  expect(bitPerfect({ ...s, route: "usb" }, 44100)).toBe(false); // the DAC has not said the rate back
  expect(bitPerfect({ ...s, bitPerfect: false }, 44100)).toBe(false);
  expect(exact({ ...s, sourceBits: 32, bits: 32 }, 44100)).toBe(false);
  expect(exact({ ...s, sourceBits: 0 }, 44100)).toBe(false);
  expect(exact({ ...s, sourceBits: 24, bits: 16 }, 44100)).toBe(false);
  expect(exact(s, 48000)).toBe(false); // resampled
  expect(exact(null, 44100)).toBe(false);
});
