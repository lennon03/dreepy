import { expect, test } from "bun:test";
import { parseRsgainTable } from "./rsgain-table";

test("reads loudness, gain and the clipping flag", () => {
  const out = "Filename\tLoudness (LUFS)\tGain (dB)\tPeak\t Peak (dB)\tPeak Type\tClipping Adjustment?\nsong.flac\t-24.50\t3.10\t0.700000\t-3.10\tTrue\tY\n";
  expect(parseRsgainTable(out)).toEqual({ loudness: -24.5, gain: 3.1, clipped: true });
  expect(parseRsgainTable("")).toBeNull();
  expect(parseRsgainTable("Filename\tLoudness (LUFS)\nsilent\t-∞\n")).toBeNull();
});
