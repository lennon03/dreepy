import { expect, test } from "bun:test";
import { reportText } from "./report";

test("the report says what was found, matched, read and how long it took", () => {
  const text = reportText({ at: 0, folders: [{
    folder: "Music", found: 700, fresh: 700, unchanged: 0, native: 690, web: 9, failed: ["a.flac: no"], index: { state: "denied", rows: 0, matched: 0 },
    ms: { list: 1200, rows: 90, index: 5, read: 21_000, native: 6900, web: 900, total: 23_000 },
  }] }, { made: 10, none: 2, ms: 120 });
  for (const line of ["Files found: 700 (700 new)", "Music permission: refused", "0 matched of 700 new", "Read natively: 690, 10 ms a file", "Read by the web reader: 9, 100 ms a file", "Failed: 1", "a.flac: no", "listing files 1.20 s", "total 23.0 s", "10 made, 2 without a picture, 10 ms a file"])
    expect(text).toContain(line);
});
