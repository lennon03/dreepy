import { expect, test } from "bun:test";
import { PlayTracker } from "./scrobble";

/** Plays from `from` to `to`, a tick a second; the events with the position they came at. */
function play(t: PlayTracker, id: number, dur: number, from: number, to: number, clock: { ms: number }) {
  const out: string[] = [];
  for (let s = from; s <= to; s++) { clock.ms += 1000; for (const e of t.tick({ id, playing: true, timeSec: s, durationSec: dur, nowMs: clock.ms })) out.push(`${e.type}@${s}`); }
  return out;
}
test("half the song, or 4 minutes", () => {
  expect(play(new PlayTracker(), 1, 200, 0, 199, { ms: 0 })).toEqual(["start@0", "scrobble@100"]);
  expect(play(new PlayTracker(), 1, 900, 0, 899, { ms: 0 })).toEqual(["start@0", "scrobble@240"]);
});
test("a short song and a skip ahead do not count", () => {
  expect(play(new PlayTracker(), 1, 30, 0, 30, { ms: 0 })).toEqual(["start@0"]);
  const t = new PlayTracker(), c = { ms: 0 };
  expect(play(t, 1, 200, 0, 10, c)).toEqual(["start@0"]);
  expect(play(t, 1, 200, 150, 199, c)).toEqual([]);
});
test("the same song on repeat counts again, a pause does not restart it", () => {
  const t = new PlayTracker(), c = { ms: 0 };
  play(t, 1, 100, 0, 100, c);
  expect(play(t, 1, 100, 0, 100, c)).toEqual(["start@0", "scrobble@50"]);
  const u = new PlayTracker();
  play(u, 2, 100, 0, 30, c);
  u.tick({ id: 2, playing: false, timeSec: 30, durationSec: 100, nowMs: (c.ms += 60_000) });
  expect(play(u, 2, 100, 31, 60, c)).toEqual(["scrobble@50"]);
});
