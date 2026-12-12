import { expect, test } from "bun:test";
import { pickUpdate, type GhRelease } from "./update-pick";

const A = "Dreepy.exe";
const rel = (tag: string, o: Partial<GhRelease> = {}, asset = A): GhRelease => ({ tag_name: tag, draft: false, prerelease: false, assets: [{ id: 1, name: asset, size: 10, digest: "sha256:ab" }], ...o });
const build = { version: "0.9.0", commit: "0fcb7eaaeb2ead9d5640a46a69cd4ed7efddac75", time: 1_700_000_000 };

test("release: newest version wins, 0.10.0 is newer than 0.9.0", () => {
  const p = pickUpdate([rel("v0.9.5"), rel("v0.10.0"), rel("v0.2.0")], "release", build, A);
  expect(p?.label).toBe("0.10.0");
  expect(p?.version).toBe("0.10.0");
});
test("release: same or older version is no update (never a downgrade)", () => {
  expect(pickUpdate([rel("v0.9.0")], "release", build, A)).toBeNull();
  expect(pickUpdate([rel("v0.8.9")], "release", build, A)).toBeNull();
});
test("release: drafts, prereleases and malformed tags are ignored", () => {
  const rs = [rel("v1.0.0", { draft: true }), rel("v1.1.0", { prerelease: true }), rel("1.2.0"), rel("v1.3"), rel("v1.4.0-beta"), rel("latest"), rel("v2.0.x")];
  expect(pickUpdate(rs, "release", build, A)).toBeNull();
});
test("release: a release without this platform's asset is ignored", () => {
  expect(pickUpdate([rel("v1.0.0", {}, "Dreepy-macos-arm64"), rel("v0.9.1")], "release", build, A)?.label).toBe("0.9.1");
  expect(pickUpdate([rel("v1.0.0", { assets: [] })], "release", build, A)).toBeNull();
});
test("release: a build with a bad version gets no update", () => {
  expect(pickUpdate([rel("v1.0.0")], "release", { ...build, version: "dev" }, A)).toBeNull();
});
test("commit: newest prerelease with a newer time and another sha", () => {
  const rs = [rel("commit-1700000100-aaaaaaa", { prerelease: true }), rel("commit-1700000200-bbbbbbb", { prerelease: true }), rel("v5.0.0")];
  const p = pickUpdate(rs, "commit", build, A);
  expect(p?.label).toBe("commit bbbbbbb");
  expect(p?.sha7).toBe("bbbbbbb");
  expect(p?.time).toBe(1_700_000_200);
});
test("commit: the running commit, older commits, drafts and bad tags are no update", () => {
  const rs = [
    rel("commit-1700000500-0fcb7ea", { prerelease: true }), // same sha
    rel("commit-1600000000-ccccccc", { prerelease: true }), // older
    rel("commit-1700000900-ddddddd", { prerelease: true, draft: true }),
    rel("commit-1700000900-ddddddd", { prerelease: false }), // not a prerelease
    rel("commit-17000009-eeeeeee", { prerelease: true }), // bad time
    rel("commit-1700000900-XYZ1234", { prerelease: true }), // bad sha
    rel("commit-1700000900-ffffffg", { prerelease: true }),
  ];
  expect(pickUpdate(rs, "commit", build, A)).toBeNull();
});
test("commit: missing asset is ignored; releases are not considered", () => {
  expect(pickUpdate([rel("commit-1700000900-ddddddd", { prerelease: true }, "Dreepy-macos-x64")], "commit", build, A)).toBeNull();
  expect(pickUpdate([rel("v9.0.0")], "commit", build, A)).toBeNull();
});
test("junk entries do not throw", () => {
  expect(pickUpdate([null, {}, { tag_name: 5 }] as never, "release", build, A)).toBeNull();
});
