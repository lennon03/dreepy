import { expect, test } from "bun:test";
import { folderGroups, folderTree, groupTracks, letterIndex, letterOf, longSongs, mostPlayed, recentlyAdded, recentlyPlayed, sortTracks, sortByTrack } from "./library";
import { listen, playAfter, type Listen } from "./plays";
import type { Track } from "./types";

const t = (id: number, o: Partial<Track> = {}) => ({ id, title: `t${id}`, artist: "A", albumArtist: "A", album: "X", trackNo: id, discNo: null, year: null, genre: null, durationSec: 200, addedAt: id, ...o }) as Track;
const ids = (l: Track[]) => l.map((x) => x.id);

test("sorting goes both ways and keeps equal ones in their order", () => {
  const l = [t(1, { title: "b" }), t(2, { title: "A" }), t(3, { title: "a10" }), t(4, { title: "a2" })];
  expect(ids(sortTracks(l, "title"))).toEqual([2, 4, 3, 1]);
  expect(ids(sortTracks(l, "title", true))).toEqual([1, 3, 4, 2]);
  expect(ids(sortTracks(l, "length", true))).toEqual([1, 2, 3, 4]);
  expect(ids(l)).toEqual([1, 2, 3, 4]);
});

test("letters", () => {
  expect([letterOf("Émile"), letterOf(" zed"), letterOf("99 Red"), letterOf("...And"), letterOf("")]).toEqual(["E", "Z", "#", "#", "#"]);
  expect(letterIndex(["1", "Abc", "abd", "Cee"])).toEqual([{ letter: "#", at: 0 }, { letter: "A", at: 1 }, { letter: "C", at: 3 }]);
});

test("grouping leaves out songs without the thing", () => {
  const g = groupTracks([t(1, { genre: "Rock" }), t(2), t(3, { genre: "Jazz" }), t(4, { genre: "Rock" })], (x) => x.genre);
  expect(g.map((x) => [x.name, ids(x.tracks)])).toEqual([["Jazz", [3]], ["Rock", [1, 4]]]);
});

test("folders, flat and as a tree", () => {
  const l = [t(1, { dir: "Music/b" }), t(2, { dir: "Music/a/deep" }), t(3, { dir: "Music" })];
  expect(folderGroups(l).map((g) => g.name)).toEqual(["b", "deep", "Music"]);
  const tree = folderTree(l);
  expect(tree.get("")!.folders).toEqual(["Music"]);
  expect(tree.get("Music")!.folders).toEqual(["Music/a", "Music/b"]);
  expect([tree.get("Music")!.count, tree.get("Music/a")!.count, ids(tree.get("Music")!.tracks)]).toEqual([3, 1, [3]]);
});

test("the made lists", () => {
  const l = [t(1, { plays: 1, playedAt: 50 }), t(2, { durationSec: 600 }), t(3, { plays: 4, playedAt: 10 })];
  expect(ids(mostPlayed(l))).toEqual([3, 1]);
  expect(ids(recentlyPlayed(l))).toEqual([1, 3]);
  expect(ids(recentlyAdded(l))).toEqual([3, 2, 1]);
  expect(ids(longSongs(l))).toEqual([2]);
});

test("a play counts after half a song heard, not after a seek", () => {
  let s: Listen | null = null, plays = 0, at = 0;
  const look = (pos: number, step = 1000, id = 1) => { const r = listen(s, { id, pos, at: (at += step), playing: true, durationSec: 100 }); s = r.state; plays += +r.played; };
  look(0); look(1); look(90); // the jump is not heard
  for (let p = 91; p <= 99; p++) look(p);
  expect(plays).toBe(0);
  for (let p = 10; p <= 60; p++) look(p);
  expect(plays).toBe(1);
  look(99); look(0); // repeat one
  for (let p = 1; p <= 55; p++) look(p);
  expect(plays).toBe(2);
  expect([playAfter(100), playAfter(3600)]).toEqual([50, 240]);
});

test("rows sort by their song and keep what else they carry", () => {
  const row = (at: number, title: string) => ({ at, t: { title } as never });
  const rows = [row(0, "b"), row(1, "a"), row(2, "b")];
  expect(sortByTrack(rows, (r) => r.t, "title").map((r) => r.at)).toEqual([1, 0, 2]);
  expect(sortByTrack(rows, (r) => r.t, "title", true).map((r) => r.at)).toEqual([0, 2, 1]);
});
