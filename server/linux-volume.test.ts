import { expect, test } from "bun:test";
import { parsePactl, parseWpctl } from "./linux-volume";

test("pactl output", () => {
  const out = "Volume: front-left: 26214 /  40% / -23.88 dB,   front-right: 26214 /  40% / -23.88 dB\n        balance 0.00\n";
  expect(parsePactl(out, "Mute: no\n")).toMatchObject({ available: true, db: -23.88, scalar: 0.4, muted: false });
  expect(parsePactl("Volume: mono: 0 /   0% / -inf dB", "Mute: yes")).toMatchObject({ db: -96, scalar: 0, muted: true });
  expect(parsePactl("", "")).toBeNull();
});

test("wpctl output", () => {
  expect(parseWpctl("Volume: 0.40\n")).toMatchObject({ db: -23.88, scalar: 0.4, muted: false });
  expect(parseWpctl("Volume: 1.00 [MUTED]\n")).toMatchObject({ db: 0, muted: true });
  expect(parseWpctl("Volume: 0.00\n")).toMatchObject({ db: -96 });
  expect(parseWpctl("error")).toBeNull();
});
