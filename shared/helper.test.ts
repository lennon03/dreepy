import { expect, test } from "bun:test";
import { EXTENSION_ID } from "./extension";
import { HELPER_PWA_ORIGINS, helperOriginAllowed } from "./helper";

test("helper origins: the PWA, extensions and extras only", () => {
  expect(helperOriginAllowed(HELPER_PWA_ORIGINS[0]!)).toBe(true);
  expect(helperOriginAllowed("chrome-extension://" + EXTENSION_ID)).toBe(true);
  expect(helperOriginAllowed("chrome-extension://" + "a".repeat(32))).toBe(false);
  expect(helperOriginAllowed("chrome-extension://short")).toBe(false);
  expect(helperOriginAllowed("https://evil.example")).toBe(false);
  expect(helperOriginAllowed(null)).toBe(false);
  expect(helperOriginAllowed("http://localhost:5173")).toBe(false);
  expect(helperOriginAllowed("http://localhost:5173", ["http://localhost:5173"])).toBe(true);
});
