// The USB driver's C++ that needs no USB (parser, repacking, ring, pacer), compiled for this machine with AddressSanitizer.
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ANDROID = join(import.meta.dir, "..", "..", "android");
const ENGINE = join(ANDROID, "app", "src", "main", "cpp", "engine");

test.skipIf(!Bun.which("g++"))("the USB driver's C++", () => {
  const out = mkdtempSync(join(tmpdir(), "dreepy-usb-native-"));
  try {
    const bin = join(out, "test");
    const build = Bun.spawnSync(["g++", "-std=c++17", "-g", "-fsanitize=address,undefined", "-fno-sanitize-recover", "-DHOST_UNIT_TEST", "-I", ENGINE,
      join(ENGINE, "uac_parser.cpp"), join(ANDROID, "usb-harness", "native_test.cpp"), "-o", bin]);
    expect(build.stderr.toString()).not.toContain("error:");
    expect(build.exitCode).toBe(0);
    const run = Bun.spawnSync([bin]);
    expect(run.stderr.toString()).not.toMatch(/runtime error|Sanitizer|Assertion/);
    expect(run.exitCode).toBe(0);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}, 240_000);
