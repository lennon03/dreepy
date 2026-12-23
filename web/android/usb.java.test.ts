// The plain Java of the app's USB output (conversion, ring, stream, format choice), compiled and run here. Needs a JDK.
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const SRC = join(ROOT, "android", "app", "src", "main", "java", "app", "dreepy", "player", "usb");

test.skipIf(!Bun.which("javac"))("the USB output's Java", () => {
  const out = mkdtempSync(join(tmpdir(), "dreepy-usb-"));
  try {
    const plain = ["Pcm", "Ring", "Output", "Stream", "Formats", "DacVolume", "Route"].map((n) => join(SRC, `${n}.java`));
    const javac = Bun.spawnSync(["javac", "-d", out, ...plain, join(ROOT, "android", "usb-harness", "Harness.java")]);
    expect(javac.stderr.toString()).not.toContain("error");
    expect(javac.exitCode).toBe(0);
    const run = Bun.spawnSync(["java", "-cp", out, "Harness"]);
    expect(run.stdout.toString()).not.toContain("FAIL");
    expect(run.exitCode).toBe(0);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}, 120_000);
