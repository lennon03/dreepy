import { describe, expect, test } from "bun:test";
import { copyName, family, key, kindOf, safePath } from "./paths";
import { LIKES, applyOp, cleanManifest, needPrints, noMemory, plan, rememberSame, resolve, type Actions, type Manifest, type Memory, type Side, type SyncList } from "./plan";

// a file is "path=content" and its size is the content's length
let clock = 1000;
type Spec = { files?: Record<string, string>; playlists?: SyncList[]; likes?: string[]; writable?: boolean };
const make = (s: Spec): Manifest => ({
  device: "d", folder: "Music", writable: s.writable ?? true,
  files: Object.entries(s.files ?? {}).map(([path, c]) => ({ path, size: c.length, mtime: clock++, print: c })),
  playlists: s.playlists ?? [], likes: s.likes ?? [],
});
const content = (m: Manifest) => Object.fromEntries(m.files.map((f) => [f.path, f.print!]));
const byName = (l: SyncList[]) => Object.fromEntries(l.map((p) => [p.name, p.songs]));

/** Does what the two devices would, on the manifests. */
function run(web: Manifest, phone: Manifest, a: Actions, memory: Memory) {
  const m: Record<Side, Manifest> = { web: structuredClone(web), phone: structuredClone(phone) };
  const before: Record<Side, Manifest> = { web, phone };
  for (const t of a.transfers) {
    const to = t.from === "web" ? "phone" : "web";
    const src = before[t.from].files.find((f) => f.path === t.path)!;
    const at = m[to].files.findIndex((f) => key(f.path) === key(t.to));
    if (at >= 0 && !t.replace) throw new Error("overwrote " + t.to);
    const file = { ...src, path: t.to, mtime: clock++ };
    if (at >= 0) m[to].files[at] = file; else m[to].files.push(file);
  }
  for (const side of ["web", "phone"] as const) {
    const paths = m[side].files.map((f) => f.path);
    const id = (p: string) => { const i = paths.indexOf(p); return i < 0 ? undefined : i; };
    for (const op of a.lists[side]) {
      if (op.name === LIKES) { m[side].likes.push(...op.songs); continue; }
      let l = m[side].playlists.find((x) => x.name === op.name);
      if (op.op === "create") { if (l) throw new Error("twice " + op.name); m[side].playlists.push((l = { name: op.name, songs: [] })); }
      l!.songs = applyOp(l!.songs.map((p) => id(p)!), op, (i) => paths[i], id).map((i) => paths[i]!);
    }
  }
  Object.assign(memory.left, a.left);
  return m;
}
/** A second run must find nothing. */
function settled(m: Record<Side, Manifest>, memory: Memory) {
  rememberSame(m.web, m.phone, memory);
  const p = plan(m.web, m.phone, memory);
  const a = resolve(p);
  expect({ copy: p.copy, conflicts: p.conflicts, ...a.lists, t: a.transfers }).toEqual({ copy: [], conflicts: [], web: [], phone: [], t: [] });
}

describe("paths", () => {
  test("what may be written", () => {
    for (const p of ["a.mp3", "A/B c/01 - x (1).flac", "Sigur Rós/( )/x.ogg"]) expect(safePath(p)).toBe(true);
    for (const p of ["", "/a.mp3", "../a.mp3", "a/../b.mp3", "a/./b.mp3", "a//b.mp3", "a\\b.mp3", "c:/a.mp3", "a?.mp3", "a\u0000.mp3", "x/.hidden.mp3", ".dreepy-1.part", "a /b.mp3", "con.mp3", "x".repeat(250) + ".mp3", 5]) expect(safePath(p)).toBe(false);
  });
  test("kinds", () => {
    expect([kindOf("a.FLAC"), kindOf("a.lrc"), kindOf("x/Cover.jpg"), kindOf("x/cover (web).png"), kindOf("x/holiday.jpg"), kindOf("run.exe")]).toEqual(["song", "lyrics", "cover", "cover", null, null]);
  });
  test("families and copy names", () => {
    expect(family("A/Song (phone 2).flac")).toBe(family("a/song.FLAC"));
    expect(family("a/song.mp3")).not.toBe(family("a/song.flac"));
    expect(copyName("a/song (web).flac", "phone", (k) => k === "a/song (phone).flac")).toBe("a/song (phone 2).flac");
  });
  test("a manifest from the other side is cleaned", () => {
    const { manifest, rejected } = cleanManifest({ writable: true, files: [{ path: "../x.mp3", size: 1 }, { path: "a.apk", size: 1 }, { path: "a.mp3", size: 2, mtime: 1 }, { path: "A.mp3", size: 3 }], likes: ["/etc/x", "a.mp3"], playlists: [{ name: "p", songs: ["..", "a.mp3"] }, { name: " " }] });
    expect(manifest.files.map((f) => f.path)).toEqual(["a.mp3"]);
    expect(rejected).toEqual(["../x.mp3", "a.apk"]);
    expect(manifest.likes).toEqual(["a.mp3"]);
    expect(manifest.playlists).toEqual([{ name: "p", songs: ["a.mp3"] }]);
  });
});

describe("files", () => {
  test("new files go both ways, then nothing is left to do", () => {
    const web = make({ files: { "a/1.flac": "one", "a/1.lrc": "words", "s.mp3": "same" } });
    const phone = make({ files: { "b/2.flac": "two!", "b/cover.jpg": "pic", "s.mp3": "same" } });
    const memory = noMemory(), p = plan(web, phone, memory);
    expect(p.conflicts).toEqual([]);
    const m = run(web, phone, resolve(p), memory);
    expect(content(m.web)).toEqual(content(m.phone));
    settled(m, memory);
  });
  test("only equal sizes are read, and not again once found equal", () => {
    const web = make({ files: { "s.mp3": "same", "t.mp3": "longer one" } }), phone = make({ files: { "s.mp3": "same", "t.mp3": "short" } });
    const memory = noMemory();
    expect(needPrints(web, phone, memory)).toEqual({ web: ["s.mp3"], phone: ["s.mp3"] });
    rememberSame(web, phone, memory);
    expect(needPrints(web, phone, memory)).toEqual({ web: [], phone: [] });
    expect(plan(web, phone, memory).conflicts.map((c) => c.id)).toEqual(["t.mp3"]);
  });
  const clash = () => ({ web: make({ files: { "a/Song.flac": "from the web" } }), phone: make({ files: { "a/song.flac": "phone's" } }), memory: noMemory() });
  test("keep both is the default, replaces nothing, and settles", () => {
    const { web, phone, memory } = clash();
    const p = plan(web, phone, memory);
    expect(p.conflicts).toHaveLength(1);
    const a = resolve(p);
    expect(a.transfers.every((t) => !t.replace)).toBe(true);
    const m = run(web, phone, a, memory);
    expect(content(m.web)).toEqual({ "a/Song.flac": "from the web", "a/song (phone).flac": "phone's" });
    expect(content(m.phone)).toEqual({ "a/song.flac": "phone's", "a/Song (web).flac": "from the web" });
    settled(m, noMemory()); // without any memory
  });
  test("keep both, interrupted half way, only does the rest", () => {
    const { web, phone, memory } = clash();
    const a = resolve(plan(web, phone, memory));
    const m = run(web, phone, { ...a, transfers: a.transfers.slice(0, 1) }, memory);
    const rest = resolve(plan(m.web, m.phone, memory)).transfers;
    expect(rest).toEqual([a.transfers[1]!]);
    settled(run(m.web, m.phone, resolve(plan(m.web, m.phone, memory)), memory), memory);
  });
  test("use one side's: replaces only the other", () => {
    for (const side of ["web", "phone"] as const) {
      const { web, phone, memory } = clash();
      const a = resolve(plan(web, phone, memory), { "a/song.flac": side });
      expect(a.transfers).toEqual([{ from: side, path: side === "web" ? "a/Song.flac" : "a/song.flac", to: side === "web" ? "a/song.flac" : "a/Song.flac", size: side === "web" ? 12 : 7, replace: true }]);
      const m = run(web, phone, a, memory);
      expect(Object.values(content(m.web))).toEqual(Object.values(content(m.phone)));
      settled(m, memory);
    }
  });
  test("skip is not asked again until a file changes", () => {
    const { web, phone, memory } = clash();
    const a = resolve(plan(web, phone, memory), { "a/song.flac": "skip" });
    expect(a.transfers).toEqual([]);
    const m = run(web, phone, a, memory);
    expect(plan(m.web, m.phone, memory)).toMatchObject({ conflicts: [], left: 1 });
    m.phone.files[0]!.mtime++;
    expect(plan(m.web, m.phone, memory).conflicts).toHaveLength(1);
  });
  test("a phone that may not be written only gives", () => {
    const web = make({ files: { "w.mp3": "w", "c.mp3": "web side" } });
    const phone = make({ files: { "p.mp3": "pp", "c.mp3": "phone" }, writable: false });
    const a = resolve(plan(web, phone, noMemory()), { "c.mp3": "web" });
    expect(a.transfers.map((t) => t.from)).toEqual(["phone"]);
  });
  test("empty files do not count", () => {
    const p = plan(make({ files: { "a.mp3": "" } }), make({ files: { "a.mp3": "song" } }), noMemory());
    expect(p.conflicts).toEqual([]);
    expect(p.copy).toEqual([{ from: "phone", path: "a.mp3", to: "a.mp3", size: 4, replace: false }]);
  });
});

describe("playlists and likes", () => {
  const files = { "1.mp3": "1", "2.mp3": "22", "3.mp3": "333" };
  const pl = (name: string, ...songs: string[]) => ({ name, songs: songs.map((s) => s + ".mp3") });
  const clash = () => ({ web: make({ files, playlists: [pl("Drive", "1", "2")] }), phone: make({ files, playlists: [pl("Drive", "3", "1")] }), memory: noMemory() });

  test("a playlist only one side has is made on the other", () => {
    const web = make({ files: { "1.mp3": "1" }, playlists: [pl("A", "1")] }), phone = make({ files: { "2.mp3": "22" }, playlists: [pl("B", "2")] });
    const memory = noMemory();
    const m = run(web, phone, resolve(plan(web, phone, memory)), memory);
    expect(byName(m.web.playlists)).toEqual(byName(m.phone.playlists));
    settled(m, memory);
  });
  test("combine appends, removes and reorders nothing, and settles", () => {
    const { web, phone, memory } = clash();
    const p = plan(web, phone, memory);
    expect(p.conflicts.map((c) => c.kind)).toEqual(["list"]);
    const m = run(web, phone, resolve(p), memory);
    expect(byName(m.web.playlists).Drive).toEqual(pl("", "1", "2", "3").songs);
    expect(byName(m.phone.playlists).Drive).toEqual(pl("", "3", "1", "2").songs);
    settled(m, memory);
  });
  test("keep both settles without memory", () => {
    const { web, phone, memory } = clash();
    const id = plan(web, phone, memory).conflicts[0]!.id;
    const m = run(web, phone, resolve(plan(web, phone, memory), { [id]: "both" }), memory);
    expect(Object.keys(byName(m.web.playlists))).toEqual(["Drive", "Drive (phone)"]);
    expect(Object.keys(byName(m.phone.playlists))).toEqual(["Drive", "Drive (web)"]);
    settled(m, noMemory());
  });
  test("use one side's keeps songs the other side cannot have", () => {
    const web = make({ files, playlists: [pl("Drive", "1", "single")] }), phone = make({ files, playlists: [pl("Drive", "2")] });
    const id = plan(web, phone, noMemory()).conflicts[0]!.id;
    const op = resolve(plan(web, phone, noMemory()), { [id]: "phone" }).lists.web[0]!;
    const paths = ["1.mp3", "2.mp3", "single.mp3"];
    expect(applyOp([0, 2], op, (i) => (i === 2 ? undefined : paths[i]), (p) => paths.indexOf(p))).toEqual([1, 2]);
  });
  test("likes gather", () => {
    const web = make({ files, likes: ["1.mp3"] }), phone = make({ files, likes: ["2.mp3", "1.mp3"] });
    const memory = noMemory(), a = resolve(plan(web, phone, memory));
    expect(a.lists).toEqual({ web: [{ op: "add", name: LIKES, songs: ["2.mp3"] }], phone: [] });
    settled(run(web, phone, a, memory), memory);
  });
  test("after keep both of a song, playlists and likes follow and nothing is asked again", () => {
    const web = make({ files: { "x.mp3": "web" }, playlists: [pl("A", "x")], likes: ["x.mp3"] });
    const phone = make({ files: { "x.mp3": "phone" }, playlists: [pl("A", "x")] });
    const memory = noMemory();
    const m = run(web, phone, resolve(plan(web, phone, memory)), memory);
    expect(m.phone.likes).toEqual(["x.mp3"]);
    settled(m, memory);
  });
});
