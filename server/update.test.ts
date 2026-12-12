import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.SEV_DATA_DIR = mkdtempSync(join(tmpdir(), "sev-update-"));
const { installUpdate } = await import("./update");

const URL_ = "https://github.com/lennon03/dreepy/releases/download/v0.2.0/Dreepy.exe";
const bytes = new TextEncoder().encode("the new app".repeat(1000));
const sha = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
const mk = (o: { digest?: string; size?: number; url?: string } = {}) => ({
  tag: "v0.2.0", label: "0.2.0", version: "0.2.0", sha7: null, time: 1,
  asset: { id: 1, name: "Dreepy.exe", size: o.size ?? bytes.length, digest: o.digest ?? "sha256:" + sha, browser_download_url: o.url ?? URL_ },
});
const good = { version: "0.2.0", commit: "a".repeat(40), time: 5 };
const seen: { url: string; auth: boolean }[] = [];
const fakeFetch = (async (u: string, init?: RequestInit) => {
  seen.push({ url: String(u), auth: !!(init?.headers as Record<string, string> | undefined)?.Authorization });
  return new Response(bytes);
}) as unknown as typeof fetch;
function setup() {
  const dir = mkdtempSync(join(tmpdir(), "sev-app-"));
  const target = join(dir, "Dreepy.exe");
  writeFileSync(target, "old app");
  return { dir, target };
}
const run = async (_: string) => good;

test("installs: the target is the new file, nothing is left over, nothing is signed in", async () => {
  const { dir, target } = setup();
  const got = await installUpdate({ target, pick: mk(), fetch: fakeFetch, run, onProgress: () => {} });
  expect(got).toEqual(good);
  expect(readFileSync(target).length).toBe(bytes.length);
  expect(readdirSync(dir)).toEqual(["Dreepy.exe"]);
  expect(seen.at(-1)).toEqual({ url: URL_, auth: false });
});

test("a wrong checksum, size, missing checksum or address leaves the app untouched", async () => {
  for (const pick of [mk({ digest: "sha256:" + "0".repeat(64) }), mk({ size: 5 }), mk({ digest: "" }), mk({ url: "https://evil.example/Dreepy.exe" })]) {
    const { dir, target } = setup();
    await expect(installUpdate({ target, pick, fetch: fakeFetch, run })).rejects.toThrow();
    expect(readFileSync(target, "utf8")).toBe("old app");
    expect(readdirSync(dir)).toEqual(["Dreepy.exe"]);
  }
});

test("a file that does not run, or is another release, is not installed", async () => {
  for (const r of [async () => { throw new Error("does not start"); }, async () => ({ ...good, version: "0.3.0" })]) {
    const { dir, target } = setup();
    await expect(installUpdate({ target, pick: mk(), fetch: fakeFetch, run: r })).rejects.toThrow();
    expect(readFileSync(target, "utf8")).toBe("old app");
    expect(readdirSync(dir)).toEqual(["Dreepy.exe"]);
  }
});

test("a commit release is checked by the start of its commit", async () => {
  const { target } = setup();
  const pick = { ...mk(), version: null, sha7: "aaaaaaa" };
  await installUpdate({ target, pick, fetch: fakeFetch, run });
  const bad = setup();
  await expect(installUpdate({ target: bad.target, pick: { ...pick, sha7: "bbbbbbb" }, fetch: fakeFetch, run })).rejects.toThrow();
});

test("a failed download (HTTP error) leaves the app untouched", async () => {
  const { dir, target } = setup();
  const f = (async () => new Response("no", { status: 404 })) as unknown as typeof fetch;
  await expect(installUpdate({ target, pick: mk(), fetch: f, run })).rejects.toThrow("404");
  expect(existsSync(join(dir, "Dreepy.new.exe"))).toBe(false);
  expect(readFileSync(target, "utf8")).toBe("old app");
});
