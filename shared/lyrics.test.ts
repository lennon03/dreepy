import { expect, test } from "bun:test";
import { embeddedLyrics, lineAt, parseLyrics } from "./lyrics";

test("LRC: tags, repeated lines, word times and offset", () => {
  const l = parseLyrics("[ar:Someone]\r\n[offset:500]\r\n[00:10.50][01:00.5]Chorus\r\n[00:05]<00:05.10>First <00:05.90>line\r\n[00:20.250]\r\nno time here", "file")!;
  expect(l.synced).toBe(true);
  expect(l.lines).toEqual([{ time: 4.5, text: "First line" }, { time: 10, text: "Chorus" }, { time: 19.75, text: "" }, { time: 60, text: "Chorus" }]);
});
test("plain text keeps its blank lines, empty text is nothing", () => {
  expect(parseLyrics("\nOne\n\nTwo\n", "web")).toEqual({ synced: false, source: "web", lines: [{ time: null, text: "One" }, { time: null, text: "" }, { time: null, text: "Two" }] });
  expect(parseLyrics(" \n", "file")).toBeNull();
});
test("lineAt", () => {
  const { lines } = parseLyrics("[00:01]a\n[00:02]b", "file")!;
  expect([0, 1, 1.9, 2, 99].map((t) => lineAt(lines, t))).toEqual([-1, 0, 0, 1, 1]);
});
test("embedded: times win over plain text", () => {
  expect(embeddedLyrics([{ text: "Plain" }, { timeStampFormat: 2, syncText: [{ timestamp: 1500, text: "Hi" }] }])).toEqual({ synced: true, source: "file", lines: [{ time: 1.5, text: "Hi" }] });
  expect(embeddedLyrics([{ text: "[00:01.00]Hi", syncText: [] }])?.synced).toBe(true);
  expect(embeddedLyrics(undefined)).toBeNull();
});
